"""What happens in the chosen GitHub repositories: commits, branches, pull
requests and issues, kept in ORION so the lists don't wait on GitHub.

Two ways in, both safe to repeat:
- webhooks (push, create, delete, pull_request, issues), as it happens;
- a catch-up when repositories are chosen and every 15 minutes, for anything
  a webhook missed: the default branch's last 30 days of commits, the
  branches, and the most recently updated pull requests and issues.

Pull requests and issues carry GitHub's `updated_at`; an older message never
overwrites a newer one.

A commit, branch or pull request is linked to a task when its message, name,
title or description holds the task's id (what ORION's own issues carry), or
the number of the GitHub issue ORION made for the task ("#12", or a branch
named like "12-fix-total").
"""

from __future__ import annotations

import logging
import re
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.github import (
    GithubBranch,
    GithubCommit,
    GithubConnection,
    GithubEvent,
    GithubIssueRow,
    GithubLink,
    GithubPull,
)
from apps.crm_api.models.task import Task
from shared.db.session import get_sessionmaker
from shared.integrations import github

log = logging.getLogger("orion.github")
DAYS = 30
PULL_ACTIONS = {"opened", "edited", "closed", "reopened", "synchronize", "ready_for_review",
                "converted_to_draft"}  # fmt: skip
ISSUE_ACTIONS = {"opened", "edited", "closed", "reopened", "assigned", "unassigned", "labeled",
                 "unlabeled", "transferred"}  # fmt: skip
_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.I)
_HASH = re.compile(r"(?<![\w/&])#(\d{1,7})\b")
_BRANCH = re.compile(r"(?:^|/)(?:issue-?|gh-)?(\d{1,7})(?:[-_]|$)", re.I)


def tracked(conn: GithubConnection | None) -> dict[int, str]:
    """Repositories the workspace chose (to report to, or for Nova): id -> name."""
    if conn is None:
        return {}
    names = {int(r["id"]): str(r["name"]) for r in conn.available}
    ids = {int(c["id"]) for c in conn.chosen} | {int(i) for i in conn.readable or []}
    return {i: names[i] for i in sorted(ids) if i in names}


# ── linking to tasks ──────────────────────────────────────────────────────
class Linker:
    """Finds the task a piece of text points at, in one repository."""

    def __init__(self, db: AsyncSession, workspace_id: uuid.UUID, repo_id: int) -> None:
        self.db, self.workspace_id, self.repo_id = db, workspace_id, repo_id
        self._issues: dict[int, uuid.UUID] | None = None
        self._tasks: dict[str, uuid.UUID | None] = {}

    async def _issue_map(self) -> dict[int, uuid.UUID]:
        if self._issues is None:
            rows = await self.db.execute(
                select(GithubLink.issue_number, GithubLink.task_id).where(
                    GithubLink.workspace_id == self.workspace_id,
                    GithubLink.repo_id == self.repo_id,
                    GithubLink.issue_number.is_not(None),
                )
            )
            self._issues = {int(n): t for n, t in rows.all() if n is not None}
        return self._issues

    async def _task(self, text: str) -> uuid.UUID | None:
        key = text.lower()
        if key not in self._tasks:
            found = await self.db.execute(
                select(Task.id).where(
                    Task.workspace_id == self.workspace_id, Task.id == uuid.UUID(key)
                )
            )
            self._tasks[key] = found.scalar_one_or_none()
        return self._tasks[key]

    async def find(self, *texts: str | None, branch: str | None = None) -> uuid.UUID | None:
        words = [t for t in (*texts, branch) if t]
        for text in words:
            for m in _UUID.finditer(text):
                if (task := await self._task(m[0])) is not None:
                    return task
        issues = await self._issue_map()
        if not issues:
            return None
        for text in [t for t in texts if t]:
            for m in _HASH.finditer(text):
                if (task := issues.get(int(m[1]))) is not None:
                    return task
        if branch:
            for m in _BRANCH.finditer(branch):
                if (task := issues.get(int(m[1]))) is not None:
                    return task
        return None


# ── storing, idempotently ─────────────────────────────────────────────────
async def _upsert(
    db: AsyncSession,
    model: Any,
    rows: list[dict[str, Any]],
    keys: list[str],
    *,
    newer: str | None = None,
    keep_old: tuple[str, ...] = (),
    keep_new: tuple[str, ...] = (),
) -> None:
    """Insert or update by `keys`. keep_old: an existing value wins over the new
    one; keep_new: the new one wins unless it's empty. newer: only when this
    column isn't older than what's stored."""
    unique: dict[tuple[Any, ...], dict[str, Any]] = {}
    for r in rows:
        unique[tuple(r[k] for k in keys)] = {k: v for k, v in r.items() if not k.startswith("_")}
    if not unique:
        return
    values = [{"id": uuid.uuid4(), **r} for r in unique.values()]
    stmt = insert(model).values(values)
    ex = stmt.excluded
    cols: dict[str, Any] = {c: ex[c] for c in values[0] if c not in (*keys, "id")}
    for c in keep_old:
        cols[c] = func.coalesce(getattr(model, c), ex[c])
    for c in keep_new:
        cols[c] = func.coalesce(ex[c], getattr(model, c))
    cols["updated_at"] = func.now()
    where = getattr(model, newer) <= ex[newer] if newer else None
    await db.execute(stmt.on_conflict_do_update(index_elements=keys, set_=cols, where=where))


def _base(conn: GithubConnection, repo_id: int, repo: str) -> dict[str, Any]:
    return {"workspace_id": conn.workspace_id, "repo_id": repo_id, "repo": repo[:200]}


async def save_commits(
    db: AsyncSession, conn: GithubConnection, repo_id: int, repo: str, rows: list[dict[str, Any]]
) -> None:
    linker = Linker(db, conn.workspace_id, repo_id)
    out = []
    for r in rows:
        if not r.get("sha"):
            continue
        task = await linker.find(r["message"], branch=r.get("branch"))
        out.append({**_base(conn, repo_id, repo), **r, "task_id": task})
    await _upsert(
        db,
        GithubCommit,
        out,
        ["workspace_id", "repo_id", "sha"],
        keep_old=("branch",),
        keep_new=("task_id", "committed_at", "author_login"),
    )


async def save_branches(
    db: AsyncSession, conn: GithubConnection, repo_id: int, repo: str, rows: list[dict[str, Any]]
) -> None:
    linker = Linker(db, conn.workspace_id, repo_id)
    out = []
    for r in rows:
        task = await linker.find(branch=r["name"])
        out.append(
            {
                **_base(conn, repo_id, repo),
                "head_sha": None,
                "protected": False,
                "pushed_at": None,
                **r,
                "deleted": False,
                "task_id": task,
            }
        )
    keep = ("head_sha", "pushed_at", "task_id")
    await _upsert(db, GithubBranch, out, ["workspace_id", "repo_id", "name"], keep_new=keep)


async def branch_gone(db: AsyncSession, conn: GithubConnection, repo_id: int, name: str) -> None:
    await db.execute(
        update(GithubBranch)
        .where(
            GithubBranch.workspace_id == conn.workspace_id,
            GithubBranch.repo_id == repo_id,
            GithubBranch.name == name,
        )
        .values(deleted=True, updated_at=func.now())
    )


async def save_pulls(
    db: AsyncSession, conn: GithubConnection, repo_id: int, repo: str, rows: list[dict[str, Any]]
) -> None:
    linker = Linker(db, conn.workspace_id, repo_id)
    out = []
    for r in rows:
        task = await linker.find(r["title"], r.get("body"), branch=r.get("head"))
        out.append({**_base(conn, repo_id, repo), **r, "task_id": task})
    for r in out:
        r.pop("body", None)
    await _upsert(
        db,
        GithubPull,
        out,
        ["workspace_id", "repo_id", "number"],
        newer="changed_at",
        keep_new=("task_id",),
    )


async def save_issues(
    db: AsyncSession, conn: GithubConnection, repo_id: int, repo: str, rows: list[dict[str, Any]]
) -> None:
    out = [{**_base(conn, repo_id, repo), **r} for r in rows]
    await _upsert(
        db, GithubIssueRow, out, ["workspace_id", "repo_id", "number"], newer="changed_at"
    )


# ── webhooks ──────────────────────────────────────────────────────────────
async def _started(db: AsyncSession, conn: GithubConnection, kind: str, model: Any, repo_id: int, **match: Any) -> None:
    """Start the automations listening for `kind`, on the row just saved."""
    from apps.crm_api.services import automation

    row_id = await db.scalar(
        select(model.id).where(
            model.workspace_id == conn.workspace_id, model.repo_id == repo_id,
            *(getattr(model, k) == v for k, v in match.items()),
        )
    )  # fmt: skip
    if row_id is not None:
        await automation.note(db, conn.workspace_id, kind, row_id)


def record(
    db: AsyncSession, workspace_id: uuid.UUID, repo_id: int, repo: str, kind: str, action: str, title: str,
    *, actor: str | None = None, number: int | None = None, ref: str | None = None, url: str = "",
    at: datetime | None = None,
) -> None:
    """One line in the repository's lasting log (GithubEvent)."""
    db.add(GithubEvent(
        workspace_id=workspace_id, repo_id=repo_id, repo=repo[:200], kind=kind[:24], action=action[:24],
        actor=(actor or None) and actor[:100], title=title[:300], number=number, ref=ref and ref[:255],
        url=url[:400], at=at or datetime.now(UTC),
    ))  # fmt: skip


def _logged(db: AsyncSession, conn: GithubConnection, repo_id: int, repo: str, event: str, data: dict[str, Any]) -> None:
    """What this webhook said, in a line people can read."""
    action, who = str(data.get("action") or ""), str((data.get("sender") or {}).get("login") or "") or None
    note = lambda kind, act, title, **kw: record(db, conn.workspace_id, repo_id, repo, kind, act, title, actor=who, **kw)  # noqa: E731
    if event == "push":
        branch = str(data.get("ref") or "").removeprefix("refs/heads/")
        if data.get("deleted"):
            return note("delete", "deleted", f"Branch {branch} deleted", ref=branch)
        commits = data.get("commits") or []
        head = str((data.get("head_commit") or {}).get("message") or "").split("\n")[0]
        many = f"{len(commits)} commit{'s' if len(commits) != 1 else ''}"
        return note("push", "pushed", f"{many} to {branch}" + (f": {head}" if head else ""), ref=branch, url=str(data.get("compare") or ""))
    if event in ("create", "delete") and data.get("ref_type") == "branch":
        name = str(data.get("ref") or "")
        return note(event, "created" if event == "create" else "deleted", f"Branch {name} {'created' if event == 'create' else 'deleted'}", ref=name)
    if event == "pull_request" and action in PULL_ACTIONS - {"labeled", "unlabeled", "edited"}:
        pr = data["pull_request"]
        act = "merged" if action == "closed" and pr.get("merged") else "updated" if action == "synchronize" else action
        return note("pull_request", act, f"#{pr['number']} {pr.get('title') or ''}", number=int(pr["number"]),
                    ref=str((pr.get("head") or {}).get("ref") or "") or None, url=str(pr.get("html_url") or ""))  # fmt: skip
    if event == "issues" and "pull_request" not in (data.get("issue") or {}) and action in {*ISSUE_ACTIONS, "deleted"} - {"labeled", "unlabeled", "edited"}:
        issue = data["issue"]
        return note("issues", action, f"#{issue['number']} {issue.get('title') or ''}", number=int(issue["number"]), url=str(issue.get("html_url") or ""))
    return None


async def heard(db: AsyncSession, conn: GithubConnection, event: str, data: dict[str, Any]) -> bool:
    """One webhook, for one workspace. Returns whether anything was stored."""
    try:
        repo_id = int(data["repository"]["id"])
    except (KeyError, TypeError, ValueError):
        return False
    names = tracked(conn)
    if repo_id not in names:
        return False  # not a repository this workspace chose
    repo = str(data["repository"].get("full_name") or names[repo_id])
    action = data.get("action")
    _logged(db, conn, repo_id, repo, event, data)
    if event == "push":
        ref = str(data.get("ref") or "")
        if not ref.startswith("refs/heads/"):
            return False  # tags
        branch = ref.removeprefix("refs/heads/")
        if data.get("deleted"):
            await branch_gone(db, conn, repo_id, branch)
            return True
        commits = [
            github.commit_row(c, branch) for c in (data.get("commits") or [])[: github.MAX_ROWS]
        ]
        await save_commits(db, conn, repo_id, repo, commits)
        if commits and data.get("after"):
            await _started(db, conn, "Commits Pushed", GithubCommit, repo_id, sha=str(data["after"])[:40])
        head = data.get("head_commit") or {}
        at = github.commit_row(head)["committed_at"] if head else None
        row = {"name": branch[:255], "head_sha": str(data.get("after") or "")[:40] or None,
               "pushed_at": at or datetime.now(UTC)}  # fmt: skip
        await save_branches(db, conn, repo_id, repo, [row])
        return True
    if event in ("create", "delete"):
        if data.get("ref_type") != "branch":
            return False
        name = str(data.get("ref") or "")[:255]
        if event == "create":
            await save_branches(db, conn, repo_id, repo, [{"name": name}])
        else:
            await branch_gone(db, conn, repo_id, name)
        return True
    if event == "pull_request" and action in PULL_ACTIONS:
        pull = data["pull_request"]
        await save_pulls(db, conn, repo_id, repo, [github.pull_row(pull)])
        kind = "Pull Request Opened" if action == "opened" else "Pull Request Merged" if action == "closed" and pull.get("merged") else None
        if kind:
            await _started(db, conn, kind, GithubPull, repo_id, number=int(pull["number"]))
        return True
    if event == "issues":
        issue = data.get("issue") or {}
        if "pull_request" in issue:
            return False
        if action == "deleted":
            await db.execute(
                delete(GithubIssueRow).where(
                    GithubIssueRow.workspace_id == conn.workspace_id,
                    GithubIssueRow.repo_id == repo_id,
                    GithubIssueRow.number == int(issue["number"]),
                )
            )
            return True
        if action in ISSUE_ACTIONS:
            await save_issues(db, conn, repo_id, repo, [github.issue_row(issue)])
            if action == "opened":
                await _started(db, conn, "GitHub Issue Opened", GithubIssueRow, repo_id, number=int(issue["number"]))
            return True
    return False


# ── catching up ───────────────────────────────────────────────────────────
async def catch_up(db: AsyncSession, conn: GithubConnection, repo_id: int, repo: str) -> None:
    """Fetch what GitHub has now for one repository and store it."""
    inst = conn.installation_id
    default = await github.default_branch(inst, repo)
    since = datetime.now(UTC) - timedelta(days=DAYS)
    branches, complete = await github.all_branches(inst, repo)
    await save_branches(db, conn, repo_id, repo, branches)
    if complete:  # anything else was deleted on GitHub
        await db.execute(
            update(GithubBranch)
            .where(
                GithubBranch.workspace_id == conn.workspace_id,
                GithubBranch.repo_id == repo_id,
                GithubBranch.name.not_in([b["name"] for b in branches] or [""]),
                GithubBranch.deleted.is_(False),
            )
            .values(deleted=True, updated_at=func.now())
        )
    await save_commits(
        db, conn, repo_id, repo, await github.recent_commits(inst, repo, default, since)
    )
    await save_pulls(db, conn, repo_id, repo, await github.recent_pulls(inst, repo))
    await save_issues(db, conn, repo_id, repo, await github.recent_issues(inst, repo))


async def catch_up_workspace(workspace_id: uuid.UUID) -> int:
    """Every chosen repository of one workspace, one transaction each.
    Stops early when GitHub asks ORION to slow down."""
    done = 0
    async with get_sessionmaker()() as db:
        repos = tracked(await _connection(db, workspace_id))
    for repo_id, repo in repos.items():
        async with get_sessionmaker()() as db:
            conn = await _connection(db, workspace_id)
            if repo_id not in tracked(conn):
                continue  # changed meanwhile
            try:
                await catch_up(db, conn, repo_id, repo)  # type: ignore[arg-type]
                await db.commit()
                done += 1
            except github.GithubError as exc:
                await db.rollback()
                log.warning("GitHub catch-up for %s stopped: %s", repo, exc)
                if exc.retry:
                    break
    return done


async def _connection(db: AsyncSession, workspace_id: uuid.UUID) -> GithubConnection | None:
    found = await db.execute(
        select(GithubConnection).where(
            GithubConnection.workspace_id == workspace_id, GithubConnection.status == "connected"
        )
    )
    return found.scalar_one_or_none()


async def catch_up_soon(workspace_id: uuid.UUID) -> None:
    """After repositories are chosen. Never raises: the schedule tries again."""
    try:
        await catch_up_workspace(workspace_id)
    except Exception:
        log.exception("GitHub catch-up failed; the schedule will try again")


async def catch_up_all() -> int:
    async with get_sessionmaker()() as db:
        rows = await db.execute(
            select(GithubConnection.workspace_id).where(GithubConnection.status == "connected")
        )
        workspaces = list(rows.scalars())
    done = 0
    for ws in workspaces:
        try:
            done += await catch_up_workspace(ws)
        except Exception:
            log.exception("GitHub catch-up failed for a workspace")
    return done


__all__ = [
    "Linker",
    "catch_up",
    "catch_up_all",
    "catch_up_soon",
    "catch_up_workspace",
    "heard",
    "tracked",
]
