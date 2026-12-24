"""GitHub: connect, choose repositories, send tasks, hear back.

GET    /api/v1/github                        connection and settings      Admin+
GET    /api/v1/github/authorize              GitHub sign-in link          Admin+
POST   /api/v1/github/callback               finish signing in            Admin+
POST   /api/v1/github/connect                pick one of several accounts Admin+
PUT    /api/v1/github/repositories           which ones, and their boards Admin+
DELETE /api/v1/github                        disconnect                   Admin+
GET    /api/v1/github/targets                where I can report a bug     tasks:write
POST   /api/v1/github/tasks/{id}             make an issue for a task     may edit it
POST   /api/v1/github/tasks/{id}/refresh     ask GitHub / try again       may see it
GET    /api/v1/github/repos                  chosen repos, with counts    tasks:read
GET    /api/v1/github/repos/{id}/commits     ?branch=                     tasks:read
GET    /api/v1/github/repos/{id}/branches    ?deleted=                    tasks:read
GET    /api/v1/github/repos/{id}/pulls       ?state=open|closed|merged    tasks:read
GET    /api/v1/github/repos/{id}/issues      ?state=open|closed           tasks:read
POST   /api/v1/github/webhook                from GitHub, signed
"""

from __future__ import annotations

import hashlib
import hmac
import json
import uuid
from typing import Annotated, Any, Literal

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    Header,
    HTTPException,
    Query,
    Request,
    status,
)
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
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
from apps.crm_api.routers.tasks import to_read
from apps.crm_api.schemas.task import TaskRead
from apps.crm_api.services import github_sync, github_track
from apps.crm_api.services.task import TaskService
from apps.crm_api.services.work import reach_of
from shared.audit.service import AuditService
from shared.auth_rbac import levels
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.rate_limit import shared_limiter
from shared.auth_rbac.service import Principal
from shared.config.settings import get_settings
from shared.db.session import get_session
from shared.integrations import github
from shared.integrations.connected_account import STATE_TTL, StateError, make_state, read_state

router = APIRouter(prefix="/api/v1/github", tags=["github"])
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
AdminUp = Annotated[Principal, Depends(levels.require_level(levels.ADMIN))]
TaskRead_ = Annotated[Principal, Depends(require_permission("tasks", "read"))]
TaskWrite = Annotated[Principal, Depends(require_permission("tasks", "write"))]
# The GitHub page, and reporting into it: given by level, or to a team (team access).
GithubRead = Annotated[Principal, Depends(require_permission("github", "read"))]
GithubReport = Annotated[Principal, Depends(require_permission("github", "report"))]
MAX_WEBHOOK = 5 * 1024 * 1024


class CallbackIn(BaseModel):
    code: str = Field(min_length=1, max_length=500)
    state: str = Field(min_length=10, max_length=2000)
    redirect_uri: str = Field(max_length=500)


class ConnectIn(BaseModel):
    choice: str = Field(min_length=10, max_length=200_000)


class RepoIn(BaseModel):
    id: int
    board: int | None = Field(default=None, ge=1)


class RepositoriesIn(BaseModel):
    repositories: list[RepoIn] = Field(max_length=50)
    #: Repositories Nova may read. Left out: unchanged.
    readable: list[int] | None = Field(default=None, max_length=50)


class LinkIn(BaseModel):
    repo_id: int


def _bad(exc: Exception) -> HTTPException:
    if isinstance(exc, github.NotConfiguredError):
        return HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc))
    return HTTPException(status.HTTP_400_BAD_REQUEST, str(exc))


# ── settings ──────────────────────────────────────────────────────────────
async def _settings(db: AsyncSession, p: Principal) -> dict[str, Any]:
    out: dict[str, Any] = {"configured": github.configured(), "connected": False}
    if not out["configured"]:
        return out
    out["install_url"] = github.install_url()
    conn = await github_sync.connection_of(db, p.workspace_id)
    if conn is None:
        return out
    out |= {
        "connected": True,
        "account": conn.account,
        "account_type": conn.account_type,
        "repositories": conn.available,
        "chosen": conn.chosen,
        "readable": conn.readable or [],
        "boards": [],
        "boards_error": None,
    }
    try:
        out["boards"] = await github.boards(conn.installation_id, conn.account, conn.account_type)
    except (github.GithubError, github.NotConfiguredError) as exc:
        out["boards_error"] = (
            "GitHub doesn't let apps use boards on a personal account. Issues still work; "
            "move the repository to an organization to use a board"
            if conn.account_type != "Organization" and getattr(exc, "status", 0) in (403, 404)
            else str(exc)
        )
    return out


@router.get("")
async def get_settings_(db: Db, p: AdminUp) -> dict[str, Any]:
    return await _settings(db, p)


@router.get("/authorize")
async def authorize(
    p: AdminUp, redirect_uri: Annotated[str, Query(max_length=500)]
) -> dict[str, str]:
    try:
        state = make_state("github", p.workspace_id, p.user_id, redirect_uri)
        return {"url": github.authorize_url(state, redirect_uri)}
    except github.NotConfiguredError as exc:
        raise _bad(exc) from exc


async def _connect(db: AsyncSession, p: Principal, found: dict[str, Any]) -> None:
    conn = (
        await db.execute(
            select(GithubConnection)
            .where(GithubConnection.workspace_id == p.workspace_id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if conn is None:
        conn = GithubConnection(workspace_id=p.workspace_id, created_by=p.user_id)
        db.add(conn)
    same = conn.installation_id == found["id"]
    ids = {r["id"] for r in found["repositories"]}
    conn.installation_id, conn.account = found["id"], found["account"]
    conn.account_type, conn.available = found["account_type"], found["repositories"]
    conn.chosen = [c for c in (conn.chosen or []) if c["id"] in ids] if same else []
    conn.readable = [i for i in (conn.readable or []) if i in ids] if same else []
    conn.status = "connected"
    await db.flush()
    await AuditService(db, p.workspace_id).record(
        action="github.connected",
        entity_type="github",
        entity_id=conn.id,
        actor_id=p.user_id,
        after={"account": conn.account, "repositories": len(ids)},
    )


@router.post("/callback")
async def callback(payload: CallbackIn, db: Db, p: AdminUp) -> dict[str, Any]:
    """Back from GitHub. Connects when there's one account to choose from."""
    try:
        nonce = read_state("github", payload.state, p.workspace_id, p.user_id, payload.redirect_uri)
        if not await shared_limiter().once(f"github-oauth:{nonce}", ttl_seconds=STATE_TTL + 60):
            raise StateError("This connection link was already used. Start again")
        token = await github.exchange_code(payload.code, payload.redirect_uri)
        found = [
            {**i, "repositories": await github.my_repositories(token, i["id"])}
            for i in (await github.my_installations(token))[:10]
        ]
    except (StateError, github.GithubError, github.NotConfiguredError) as exc:
        raise _bad(exc) from exc
    if len(found) == 1:
        await _connect(db, p, found[0])
        return {"connected": True, "choices": []}
    # None yet: the app still has to be installed. Several: the person picks one.
    # Each choice is signed, so only what GitHub just told us can come back.
    return {
        "connected": False,
        "choices": [
            {
                "account": i["account"],
                "repositories": len(i["repositories"]),
                "choice": f"{json.dumps(i)}\n{make_state(_purpose(i), p.workspace_id, p.user_id, '')}",
            }
            for i in found
        ],
    }


def _purpose(found: dict[str, Any]) -> str:
    return "github-choice:" + hashlib.sha256(json.dumps(found).encode()).hexdigest()


@router.post("/connect")
async def connect(payload: ConnectIn, db: Db, p: AdminUp) -> dict[str, Any]:
    try:
        data, _, proof = payload.choice.rpartition("\n")
        found = json.loads(data)
        read_state(_purpose(found), proof, p.workspace_id, p.user_id, "")
    except (ValueError, StateError) as exc:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "That choice expired. Connect GitHub again"
        ) from exc
    await _connect(db, p, found)
    return await _settings(db, p)


@router.put("/repositories")
async def choose(
    payload: RepositoriesIn, db: Db, p: AdminUp, background: BackgroundTasks
) -> dict[str, Any]:
    conn = await github_sync.connection_of(db, p.workspace_id)
    if conn is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Connect GitHub first")
    known = {r["id"] for r in conn.available}
    if any(
        i not in known for i in [*(r.id for r in payload.repositories), *(payload.readable or [])]
    ):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "That repository isn't available to ORION"
        )
    titles: dict[int, str] = {}
    if any(r.board for r in payload.repositories):
        try:
            rows = await github.boards(conn.installation_id, conn.account, conn.account_type)
        except (github.GithubError, github.NotConfiguredError) as exc:
            raise _bad(exc) from exc
        titles = {b["number"]: b["title"] for b in rows}
    if any(r.board and r.board not in titles for r in payload.repositories):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "That board isn't there any more")
    seen = {r.id: r for r in payload.repositories}
    conn.chosen = [
        {"id": r.id, "board": r.board, "board_title": titles.get(r.board or 0)}
        for r in seen.values()
    ]
    if payload.readable is not None:
        conn.readable = sorted(set(payload.readable))
    await db.flush()
    names = {r["id"]: r["name"] for r in conn.available}
    await AuditService(db, p.workspace_id).record(
        action="github.repositories_chosen",
        entity_type="github",
        entity_id=conn.id,
        actor_id=p.user_id,
        after={
            "repositories": [names[i] for i in seen],
            "nova_may_read": [names[i] for i in conn.readable or [] if i in names],
        },
    )
    # Fill in commits, branches, pull requests and issues once this is saved.
    background.add_task(github_track.catch_up_soon, p.workspace_id)
    return await _settings(db, p)


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
async def disconnect(db: Db, p: AdminUp) -> None:
    """Existing issues stay on GitHub, and their links stay on the tasks."""
    conn = await github_sync.connection_of(db, p.workspace_id)
    if conn is None:
        return
    await AuditService(db, p.workspace_id).record(
        action="github.disconnected",
        entity_type="github",
        entity_id=conn.id,
        actor_id=p.user_id,
        before={"account": conn.account},
    )
    await db.delete(conn)
    await db.flush()


# ── tasks ─────────────────────────────────────────────────────────────────
@router.get("/targets")
async def targets(db: Db, p: GithubReport) -> list[dict[str, Any]]:
    conn = await github_sync.connection_of(db, p.workspace_id)
    rows = [github_sync.chosen_repo(conn, c["id"]) for c in conn.chosen] if conn else []
    return [
        {"id": r["id"], "name": r["name"], "private": r["private"], "board": r["board_title"]}
        for r in rows
        if r
    ]


@router.post("/tasks/{task_id}", response_model=TaskRead)
async def make_issue(
    task_id: uuid.UUID, payload: LinkIn, db: Db, p: GithubReport, background: BackgroundTasks
) -> TaskRead:
    reach = await reach_of(db, p)
    task = await TaskService(db, reach).get(task_id, lock=True)
    if task is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Task not found")
    if not reach.may_edit(task):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can't send this task to GitHub")
    existing = await db.execute(select(GithubLink.id).where(GithubLink.task_id == task.id))
    if existing.scalar_one_or_none() is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "This task already has a GitHub issue")
    link = await github_sync.link_task(db, task, payload.repo_id, p.user_id)
    if link is None:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "That repository isn't open for reporting"
        )
    background.add_task(github_sync.send_soon, link.id)
    return (await to_read(db, reach, [task]))[0]


@router.post("/tasks/{task_id}/refresh", response_model=TaskRead)
async def refresh(task_id: uuid.UUID, db: Db, p: TaskRead_) -> TaskRead:
    """Send what's waiting, or ask GitHub where the issue stands."""
    reach = await reach_of(db, p)
    task = await TaskService(db, reach).get(task_id)
    link = None
    if task is not None:
        found = await db.execute(select(GithubLink).where(GithubLink.task_id == task.id))
        link = found.scalar_one_or_none()
    if task is None or link is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Task not found")
    if not await shared_limiter().hit(f"github-refresh:{p.user_id}", limit=20):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many checks. Wait a minute")
    if link.status == "synced":
        try:
            await github_sync.check(db, link)
        except (github.GithubError, github.NotConfiguredError) as exc:
            raise _bad(exc) from exc
    else:
        link.status = "pending"
        await db.flush()
        claimed = await github_sync.claim(db, link.id, now_please=True)
        if claimed is not None:  # otherwise it's being sent this very moment
            await github_sync.send(db, claimed)
    await db.refresh(task)
    return (await to_read(db, reach, [task]))[0]


# ── webhook ───────────────────────────────────────────────────────────────
@router.post("/webhook", status_code=status.HTTP_204_NO_CONTENT)
async def webhook(
    request: Request,
    db: Db,
    x_hub_signature_256: Annotated[str, Header()] = "",
    x_github_event: Annotated[str, Header()] = "",
) -> None:
    secret = get_settings().github_webhook_secret.get_secret_value()
    if not secret:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not Found")
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > MAX_WEBHOOK:
            raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Too large")
    expected = "sha256=" + hmac.new(secret.encode(), bytes(body), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, x_hub_signature_256):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Bad signature")
    try:
        data = json.loads(bytes(body))
        installation = int(data["installation"]["id"])
    except (ValueError, KeyError, TypeError):
        return  # a ping, or something we didn't ask for
    action = data.get("action")
    if x_github_event == "installation" and action in ("deleted", "suspend"):
        await db.execute(
            update(GithubConnection)
            .where(GithubConnection.installation_id == installation)
            .values(status="removed")
        )
        return
    # The signature proves GitHub sent it; the installation, which workspace it's for.
    conns = await db.execute(
        select(GithubConnection).where(
            GithubConnection.installation_id == installation,
            GithubConnection.status == "connected",
        )
    )
    for conn in list(conns.scalars()):
        await github_track.heard(db, conn, x_github_event, data)
    if x_github_event != "issues" or action not in ("closed", "reopened"):
        return
    links = await db.execute(
        select(GithubLink.id)
        .join(
            GithubConnection,
            # The signature proves GitHub sent it; this proves it's about this workspace.
            (GithubConnection.workspace_id == GithubLink.workspace_id)
            & (GithubConnection.installation_id == installation)
            & (GithubConnection.status == "connected"),
        )
        .where(
            GithubLink.repo_id == int(data["repository"]["id"]),
            GithubLink.issue_number == int(data["issue"]["number"]),
        )
    )
    got = github.issue(data["issue"])
    who = str((data.get("sender") or {}).get("login") or "")[:100] or None
    for link_id in list(links.scalars()):
        await github_sync.heard(db, link_id, state=got["state"], at=got["at"], by=who)


# ── commits, branches, pull requests, issues ──────────────────────────────
PerPage = Annotated[int, Query(ge=1, le=100)]
PageNo = Annotated[int, Query(ge=1, le=1000)]


async def _tracked(
    db: AsyncSession, p: Principal
) -> tuple[GithubConnection | None, dict[int, str]]:
    conn = await github_sync.connection_of(db, p.workspace_id)
    return conn, github_track.tracked(conn)


async def _repo(db: AsyncSession, p: Principal, repo_id: int) -> str:
    _, names = await _tracked(db, p)
    if repo_id not in names:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Repository not found")
    return names[repo_id]


async def _counts(db: AsyncSession, p: Principal, model: Any, *where: Any) -> dict[int, int]:
    rows = await db.execute(
        select(model.repo_id, func.count())
        .where(model.workspace_id == p.workspace_id, *where)
        .group_by(model.repo_id)
    )
    return {int(r): int(n) for r, n in rows.all()}


@router.get("/repos")
async def repos(db: Db, p: GithubRead) -> list[dict[str, Any]]:
    """The repositories ORION follows, with how much is in each."""
    conn, names = await _tracked(db, p)
    if conn is None:
        return []
    private = {int(r["id"]): bool(r.get("private")) for r in conn.available}
    commits = await _counts(db, p, GithubCommit)
    branches = await _counts(db, p, GithubBranch, GithubBranch.deleted.is_(False))
    pulls = await _counts(db, p, GithubPull, GithubPull.state == "open")
    issues = await _counts(db, p, GithubIssueRow, GithubIssueRow.state == "open")
    return [
        {
            "id": i,
            "name": n,
            "private": private.get(i, True),
            "commits": commits.get(i, 0),
            "branches": branches.get(i, 0),
            "open_pulls": pulls.get(i, 0),
            "open_issues": issues.get(i, 0),
            # Issues can be reported here (an Admin ticked "Report bugs")
            "can_report": github_sync.chosen_repo(conn, i) is not None,
        }
        for i, n in names.items()
    ]


async def _list(db: AsyncSession, query: Any, page: int, per_page: int, row: Any) -> dict[str, Any]:
    total = (await db.execute(select(func.count()).select_from(query.subquery()))).scalar_one()
    got = await db.execute(query.offset((page - 1) * per_page).limit(per_page))
    return {
        "items": [row(r) for r in got.all()],
        "total": total,
        "page": page,
        "per_page": per_page,
    }


def _id(value: uuid.UUID | None) -> str | None:
    return str(value) if value else None


@router.get("/repos/{repo_id}/activity")
async def activity(
    repo_id: int,
    db: Db,
    p: GithubRead,
    kind: Annotated[str | None, Query(pattern=r"^(push|pull_request|issues|branch|orion)$")] = None,
    page: PageNo = 1,
    per_page: PerPage = 30,
) -> dict[str, Any]:
    """Everything that happened in the repository, newest first: what GitHub sent
    (pushes, pull requests, issues, branches) and the issues ORION opened there."""
    await _repo(db, p, repo_id)
    q = select(GithubEvent).where(GithubEvent.workspace_id == p.workspace_id, GithubEvent.repo_id == repo_id)
    if kind == "branch":
        q = q.where(GithubEvent.kind.in_(("create", "delete")))
    elif kind:
        q = q.where(GithubEvent.kind == kind)
    q = q.order_by(GithubEvent.at.desc(), GithubEvent.id)

    def row(r: Any) -> dict[str, Any]:
        e: GithubEvent = r[0]
        return {"id": str(e.id), "kind": e.kind, "action": e.action, "actor": e.actor, "title": e.title,
                "number": e.number, "ref": e.ref, "url": e.url, "at": e.at}  # fmt: skip

    return await _list(db, q, page, per_page, row)


@router.get("/repos/{repo_id}/commits")
async def commits(
    repo_id: int,
    db: Db,
    p: GithubRead,
    branch: Annotated[str | None, Query(max_length=255)] = None,
    page: PageNo = 1,
    per_page: PerPage = 30,
) -> dict[str, Any]:
    await _repo(db, p, repo_id)
    q = select(GithubCommit).where(
        GithubCommit.workspace_id == p.workspace_id, GithubCommit.repo_id == repo_id
    )
    if branch:
        q = q.where(GithubCommit.branch == branch)
    q = q.order_by(GithubCommit.committed_at.desc().nulls_last(), GithubCommit.sha)

    def row(r: Any) -> dict[str, Any]:
        c: GithubCommit = r[0]
        return {
            "sha": c.sha,
            "title": c.title,
            "message": c.message,
            "author_login": c.author_login,
            "author_name": c.author_name,
            "committed_at": c.committed_at,
            "url": c.url,
            "branch": c.branch,
            "task_id": _id(c.task_id),
        }

    return await _list(db, q, page, per_page, row)


@router.get("/repos/{repo_id}/branches")
async def branches(
    repo_id: int,
    db: Db,
    p: GithubRead,
    deleted: bool = False,
    page: PageNo = 1,
    per_page: PerPage = 30,
) -> dict[str, Any]:
    await _repo(db, p, repo_id)
    q = select(GithubBranch).where(
        GithubBranch.workspace_id == p.workspace_id, GithubBranch.repo_id == repo_id
    )
    if not deleted:
        q = q.where(GithubBranch.deleted.is_(False))
    q = q.order_by(GithubBranch.pushed_at.desc().nulls_last(), GithubBranch.name)

    def row(r: Any) -> dict[str, Any]:
        b: GithubBranch = r[0]
        return {
            "name": b.name,
            "head_sha": b.head_sha,
            "protected": b.protected,
            "pushed_at": b.pushed_at,
            "deleted": b.deleted,
            "task_id": _id(b.task_id),
        }

    return await _list(db, q, page, per_page, row)


@router.get("/repos/{repo_id}/pulls")
async def pulls(
    repo_id: int,
    db: Db,
    p: GithubRead,
    state: Literal["open", "closed", "merged", "all"] = "all",
    page: PageNo = 1,
    per_page: PerPage = 30,
) -> dict[str, Any]:
    await _repo(db, p, repo_id)
    q = select(GithubPull).where(
        GithubPull.workspace_id == p.workspace_id, GithubPull.repo_id == repo_id
    )
    if state != "all":
        q = q.where(GithubPull.state == state)
    q = q.order_by(GithubPull.changed_at.desc(), GithubPull.number.desc())

    def row(r: Any) -> dict[str, Any]:
        x: GithubPull = r[0]
        return {
            "number": x.number,
            "title": x.title,
            "state": x.state,
            "draft": x.draft,
            "author": x.author,
            "head": x.head,
            "base": x.base,
            "url": x.url,
            "opened_at": x.opened_at,
            "updated_at": x.changed_at,
            "merged_at": x.merged_at,
            "closed_at": x.closed_at,
            "task_id": _id(x.task_id),
        }

    return await _list(db, q, page, per_page, row)


@router.get("/repos/{repo_id}/issues")
async def repo_issues(
    repo_id: int,
    db: Db,
    p: GithubRead,
    state: Literal["open", "closed", "all"] = "all",
    page: PageNo = 1,
    per_page: PerPage = 30,
) -> dict[str, Any]:
    await _repo(db, p, repo_id)
    q = (
        select(GithubIssueRow, GithubLink.task_id)
        .outerjoin(
            GithubLink,
            (GithubLink.workspace_id == GithubIssueRow.workspace_id)
            & (GithubLink.repo_id == GithubIssueRow.repo_id)
            & (GithubLink.issue_number == GithubIssueRow.number),
        )
        .where(GithubIssueRow.workspace_id == p.workspace_id, GithubIssueRow.repo_id == repo_id)
    )
    if state != "all":
        q = q.where(GithubIssueRow.state == state)
    q = q.order_by(GithubIssueRow.changed_at.desc(), GithubIssueRow.number.desc())

    def row(r: Any) -> dict[str, Any]:
        i: GithubIssueRow = r[0]
        return {
            "number": i.number,
            "title": i.title,
            "state": i.state,
            "author": i.author,
            "assignees": i.assignees,
            "labels": i.labels,
            "url": i.url,
            "opened_at": i.opened_at,
            "updated_at": i.changed_at,
            "closed_at": i.closed_at,
            "task_id": _id(r[1]),
        }

    return await _list(db, q, page, per_page, row)


__all__ = ["router"]
