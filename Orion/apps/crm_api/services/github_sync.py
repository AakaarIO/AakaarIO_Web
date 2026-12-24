"""Keeps a task and its GitHub issue telling the same story.

ORION -> GitHub: the link is marked `pending` in the same transaction as the
task change, so nothing is lost if GitHub (or ORION) goes down. It is sent
right after the request, and a scheduled job retries with growing gaps.

GitHub -> ORION: webhooks, plus an hourly check of open ones in case a webhook
was missed. A closed issue hands the task in for review; a person still
approves it. A reopened issue reopens the task.

Creating is safe to repeat: the issue carries a hidden marker with the task's
id, and any retry looks for it before making another.
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import event, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from apps.crm_api.models.github import GithubConnection, GithubLink
from apps.crm_api.models.task import Task, TaskEvent
from shared.config.settings import get_settings
from shared.db import session as db_session
from shared.db.session import get_sessionmaker
from shared.integrations import github

log = logging.getLogger("orion.github")
BATCH = 50
LEASE = timedelta(minutes=5)
# P0 to P3, as ORION shows them. An unknown one (a future level) still sends.
SEVERITY = {"urgent": "P0 · Urgent", "high": "P1 · High", "medium": "P2 · Medium", "low": "P3 · Low"}


def _marker(task_id: uuid.UUID) -> str:
    return f"<!-- orion-task:{task_id} -->"


def _body(task: Task) -> str:
    # No names or email addresses: the repository may be public.
    parts = [
        task.description or "",
        f"---\n_{SEVERITY.get(task.priority, task.priority.title())} priority. Reported from ORION._",
    ]
    return "\n\n".join([p for p in parts if p] + [_marker(task.id)])


def _wanted_state(task: Task, link: GithubLink) -> str:
    if task.stage == "done":
        return "closed"
    if task.stage == "review":  # leave it as it is until someone approves
        return link.issue_state or "open"
    return "open"


async def connection_of(db: AsyncSession, workspace_id: uuid.UUID) -> GithubConnection | None:
    found = await db.execute(
        select(GithubConnection).where(
            GithubConnection.workspace_id == workspace_id, GithubConnection.status == "connected"
        )
    )
    return found.scalar_one_or_none()


def chosen_repo(conn: GithubConnection, repo_id: int) -> dict[str, Any] | None:
    """A repository an Admin opened for reporting, with its board."""
    names = {r["id"]: r for r in conn.available}
    for c in conn.chosen:
        if c["id"] == repo_id and repo_id in names:
            return {**names[repo_id], **c}
    return None


async def link_task(db: AsyncSession, task: Task, repo_id: int, by: uuid.UUID | None) -> GithubLink | None:
    """Queue an issue for this task. None if that repository isn't open for it."""
    conn = await connection_of(db, task.workspace_id)
    repo = chosen_repo(conn, repo_id) if conn else None
    if repo is None:
        return None
    link = GithubLink(
        workspace_id=task.workspace_id,
        created_by=by,
        task_id=task.id,
        repo_id=repo_id,
        repo=repo["name"],
        board=repo.get("board"),
        board_state="wanted" if repo.get("board") else "none",
        status="pending",
        attempts=0,
        next_try=datetime.now(UTC),
    )
    db.add(link)
    await db.flush()
    return link


async def task_changed(db: AsyncSession, task: Task, *, text: bool) -> uuid.UUID | None:
    """Queue what changed on a linked task. Returns the link to send, if any."""
    link = (
        await db.execute(select(GithubLink).where(GithubLink.task_id == task.id).with_for_update())
    ).scalar_one_or_none()
    if link is None:
        return None
    link.status, link.next_try, link.error = "pending", datetime.now(UTC), None
    link.revision += 1
    link.send_text = link.send_text or text
    await db.flush()
    return link.id


def send_after_commit(db: AsyncSession, link_id: uuid.UUID) -> None:
    """Send this link's issue as soon as the change that made it is saved (an
    automation step has no response to wait for). The worker catches any missed."""
    db.sync_session.info.setdefault("github_send", []).append(link_id)


def _sent_after_commit(session: Session) -> None:
    ids = session.info.pop("github_send", None)
    if not ids or db_session._pooling_disabled or get_settings().environment == "test":
        return
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return  # no loop stays around (Celery): the worker sends it
    for link_id in ids:
        task = loop.create_task(send_soon(link_id))
        _sending.add(task)
        task.add_done_callback(_sending.discard)


_sending: set[asyncio.Task[None]] = set()
event.listen(Session, "after_commit", _sent_after_commit)
# Not saved: nothing to send.
event.listen(Session, "after_rollback", lambda session: session.info.pop("github_send", None))


# ── ORION -> GitHub ───────────────────────────────────────────────────────
async def claim(
    db: AsyncSession, link_id: uuid.UUID | None = None, *, now_please: bool = False
) -> GithubLink | None:
    """Take one waiting link. Committed, so the lease protects it while ORION
    talks to GitHub without holding any lock: a slow GitHub never makes
    someone's save wait, and no two senders create the same issue."""
    now = datetime.now(UTC)
    stmt = select(GithubLink).where(
        GithubLink.status == "pending",
        or_(GithubLink.lease_until.is_(None), GithubLink.lease_until < now),
    )
    if not now_please:
        stmt = stmt.where(GithubLink.next_try <= now)
    if link_id is not None:
        stmt = stmt.where(GithubLink.id == link_id)
    stmt = stmt.order_by(GithubLink.next_try).limit(1).with_for_update(skip_locked=True)
    link = (await db.execute(stmt)).scalar_one_or_none()
    if link is not None:
        link.lease_until = now + LEASE
        link.attempts = min(link.attempts + 1, 100)
        await db.commit()
    return link


def _took(link: GithubLink, got: dict[str, Any]) -> None:
    link.issue_number, link.issue_id, link.issue_url = got["number"], got["id"], got["url"][:400]
    if link.remote_at is None or got["at"] >= link.remote_at:  # a webhook may have been quicker
        link.issue_state, link.remote_at = got["state"], got["at"]


async def _talk(
    conn: GithubConnection, link: GithubLink, task: Task
) -> tuple[dict[str, Any] | None, str]:
    """The calls to GitHub. Returns the issue as it now is, and the board's state."""
    installation, repo, got = conn.installation_id, link.repo, None
    number, state = link.issue_number, link.issue_state
    try:
        if number is None:
            # Not the first try: an earlier one may have got as far as creating it.
            if link.attempts > 1:
                got = await github.find_issue(installation, repo, _marker(task.id))
            got = got or await github.create_issue(
                installation,
                repo,
                title=task.title,
                body=_body(task),
                labels=["bug"] if task.kind == "bug" else [],
            )
            number, state = got["number"], got["state"]
        fields: dict[str, Any] = {}
        if link.send_text:
            fields |= {"title": task.title, "body": _body(task)}
        wanted = _wanted_state(task, link)
        if wanted != state:
            reason = "completed" if wanted == "closed" else "reopened"
            fields |= {"state": wanted, "state_reason": reason}
        if fields:
            assert number is not None
            got = await github.update_issue(installation, repo, number, fields)
        if link.board_state != "wanted" or link.board is None:
            return got, link.board_state
        issue_id = got["id"] if got else link.issue_id
        assert issue_id is not None
        try:
            await github.add_to_board(
                installation, conn.account, conn.account_type, link.board, issue_id
            )
            return got, "added"
        except github.GithubError as exc:
            if exc.retry:
                raise
            return got, "refused"  # the issue itself is fine
    except github.GithubError as exc:
        exc.got = got  # keep what did work
        raise


async def send(db: AsyncSession, link: GithubLink) -> bool:
    """Tell GitHub about a claimed link, and commit. Returns whether the task
    changed again meanwhile, so there is more to send."""
    task = await db.get(Task, link.task_id, populate_existing=True)
    conn = await connection_of(db, link.workspace_id)
    revision = link.revision
    await db.commit()  # nothing is locked while we wait for GitHub
    if task is None:
        return False
    got: dict[str, Any] | None = None
    board, error, retry = link.board_state, None, False
    if conn is None or not any(r["id"] == link.repo_id for r in conn.available):
        error = "This repository is no longer connected to ORION"
    else:
        try:
            got, board = await _talk(conn, link, task)
        except github.NotConfiguredError as exc:
            error = str(exc)
        except github.GithubError as exc:
            got, error, retry = exc.got, str(exc), exc.retry

    await db.refresh(link, with_for_update=True)
    link.lease_until = None
    if got is not None:
        if link.issue_number is None:  # ORION just opened it: the repository's log says so
            from apps.crm_api.services import github_track

            github_track.record(
                db, link.workspace_id, link.repo_id, link.repo, "orion", "opened", f"#{got['number']} {task.title}",
                actor="ORION", number=int(got["number"]), url=str(got.get("url") or ""),
            )  # fmt: skip
            if conn is not None:  # in the Issues list now, not only when GitHub's webhook comes
                row = {"number": int(got["number"]), "title": task.title[:300], "state": got["state"], "author": None,
                       "assignees": [], "labels": ["bug"] if task.kind == "bug" else [], "url": str(got["url"])[:400],
                       "opened_at": got["at"], "changed_at": got["at"], "closed_at": None}  # fmt: skip
                await github_track.save_issues(db, conn, link.repo_id, link.repo, [row])
        _took(link, got)
    link.board_state = board
    link.error = error[:300] if error else None
    again = False
    if retry:
        wait = min(2 ** min(link.attempts, 7), 120)
        link.next_try = datetime.now(UTC) + timedelta(minutes=wait)
    elif link.revision != revision:
        again = True  # still pending, with something newer to say
    elif error:
        link.status = "failed"
    else:
        link.status, link.attempts, link.send_text = "synced", 0, False
    await db.commit()
    return again


async def send_soon(link_id: uuid.UUID) -> None:
    """Runs after the response, in its own transaction. Never raises: the
    scheduled job picks up whatever this doesn't finish."""
    try:
        async with get_sessionmaker()() as db:
            while (link := await claim(db, link_id)) is not None and await send(db, link):
                pass
    except Exception:
        log.exception("sending a task to GitHub failed; it will be retried")


async def send_due() -> int:
    """Everything waiting, one short transaction each."""
    sent = 0
    while sent < BATCH:
        async with get_sessionmaker()() as db:
            link = await claim(db)
            if link is None:
                break
            await send(db, link)
            sent += 1
    return sent


# ── GitHub -> ORION ───────────────────────────────────────────────────────
async def heard(
    db: AsyncSession, link_id: uuid.UUID, *, state: str, at: datetime, by: str | None = None
) -> bool:
    """GitHub says the issue is open or closed. Returns whether the task moved."""
    task_id = (
        await db.execute(select(GithubLink.task_id).where(GithubLink.id == link_id))
    ).scalar_one_or_none()
    if task_id is None:
        return False
    # The task first, then its link: the order a person's own change takes them in.
    task = (
        await db.execute(
            select(Task)
            .where(Task.id == task_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).scalar_one()
    link = (
        await db.execute(
            select(GithubLink)
            .where(GithubLink.id == link_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).scalar_one()
    if link.remote_at is not None and at < link.remote_at:
        return False  # an older message arriving late
    link.remote_at = at
    if link.issue_state == state:
        await db.flush()
        return False  # our own change coming back to us
    link.issue_state = state
    before = task.stage
    if state == "closed" and before in ("todo", "in_progress"):
        task.submitted_at, task.stage = at, "review"
    elif state == "open" and before in ("review", "done"):
        task.stage = "in_progress"
    else:
        await db.flush()
        return False
    for kind, old, new in (("github", by, state), ("stage", before, task.stage)):
        db.add(
            TaskEvent(
                workspace_id=task.workspace_id, task_id=task.id, kind=kind, before=old, after=new
            )
        )
    await db.flush()
    return True


async def check(db: AsyncSession, link: GithubLink) -> None:
    """Ask GitHub where the issue stands now."""
    conn = await connection_of(db, link.workspace_id)
    if conn is None or link.issue_number is None:
        return
    got = await github.get_issue(conn.installation_id, link.repo, link.issue_number)
    await heard(db, link.id, state=got["state"], at=got["at"])


async def check_open(limit: int = 200) -> int:
    """Hourly: catches webhooks that never arrived."""
    async with get_sessionmaker()() as db:
        ids = list(
            (
                await db.execute(
                    select(GithubLink.id)
                    .join(Task, Task.id == GithubLink.task_id)
                    .where(
                        GithubLink.status == "synced",
                        or_(
                            Task.stage != "done",
                            Task.completed_at > datetime.now(UTC) - timedelta(days=7),
                        ),
                    )
                    .order_by(GithubLink.updated_at)
                    .limit(limit)
                )
            ).scalars()
        )
    for link_id in ids:
        async with get_sessionmaker()() as db:
            link = await db.get(GithubLink, link_id)
            if link is None:
                continue
            try:
                await check(db, link)
            except (github.GithubError, github.NotConfiguredError) as exc:
                log.warning("checking a GitHub issue failed: %s", exc)
                if getattr(exc, "retry", False):
                    break  # GitHub is down or rate-limiting: leave the rest for next time
            link.updated_at = datetime.now(UTC)
            await db.commit()
    return len(ids)


__all__ = [
    "check",
    "check_open",
    "chosen_repo",
    "claim",
    "connection_of",
    "heard",
    "link_task",
    "send",
    "send_due",
    "send_soon",
    "task_changed",
]
