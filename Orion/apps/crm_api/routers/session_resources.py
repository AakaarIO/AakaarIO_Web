"""A session's resources: documents, links and queries.

    GET    /api/v1/sessions/{id}/resources                    everything, newest first
    POST   /api/v1/sessions/{id}/files?name=&note=            upload (raw body, up to 20 MB)
    POST   /api/v1/sessions/{id}/links                        save a link
    GET    /api/v1/sessions/{id}/files/{file_id}/content      download a document
    DELETE /api/v1/sessions/{id}/files/{file_id}              whoever added it, or a session manager
    POST   /api/v1/sessions/{id}/queries                      raise a query
    PATCH  /api/v1/sessions/{id}/queries/{query_id}           resolve, reopen: asker or manager
    DELETE /api/v1/sessions/{id}/queries/{query_id}           the asker or a manager
    POST   /api/v1/sessions/{id}/queries/{query_id}/replies   answer a query
    DELETE /api/v1/sessions/{id}/queries/{query_id}/replies/{reply_id}   its author or a manager

Everyone who can see the session can read and add. A closed session is a
record: its resources stay readable but nothing more is added or removed.
Documents are encrypted at rest like Company documents.
"""

from __future__ import annotations

import hashlib
import uuid
from datetime import UTC, datetime
from typing import Annotated, Any
from urllib.parse import quote, urlsplit

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    Request,
    Response,
    status,
)
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.session_resource import (
    SessionFile,
    SessionFileBlob,
    SessionQuery,
    SessionQueryReply,
)
from apps.crm_api.models.team import TeamMember
from apps.crm_api.models.work_session import WorkSession
from apps.crm_api.routers.sessions import _can_manage, _session
from apps.crm_api.services import notify as nt
from apps.crm_api.services import tracker
from apps.crm_api.services.work import reach_of
from shared.audit.service import AuditService
from shared.auth_rbac import levels
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.models.workspace import Workspace
from shared.db.session import get_session
from shared.security.vault import VaultError, open_file, seal_file

router = APIRouter(prefix="/api/v1/sessions", tags=["sessions"])
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
Read = Annotated[Principal, Depends(require_permission("tasks", "read"))]

FILE_MAX = 20 * 1024 * 1024
#: All session documents of a workspace together.
QUOTA = 500 * 1024 * 1024


# ── access ────────────────────────────────────────────────────────────────
async def _in_the_room(db: AsyncSession, p: Principal, s: WorkSession) -> bool:
    """Who may see a session's documents and queries.

    Narrower than seeing the session itself: a Manager sees the sessions of
    their reports' teams, but the documents stay with the team. Owners and
    Admins, whoever made the session, and the team's own members get in; a
    company-wide session (no team) is everyone's.
    """
    if p.level >= levels.ADMIN or s.team_id is None or s.created_by == p.user_id:
        return True
    member = await db.execute(
        select(TeamMember.user_id).where(
            TeamMember.workspace_id == p.workspace_id,
            TeamMember.team_id == s.team_id,
            TeamMember.user_id == p.user_id,
        )
    )
    return member.first() is not None


async def _open(db: AsyncSession, p: Principal, session_id: uuid.UUID) -> WorkSession:
    """The session, if the caller may use its resources.

    404 if they can't see the session at all, 403 if they can see it but
    aren't on its team.
    """
    s = await _session(db, p, await reach_of(db, p), session_id)
    if not await _in_the_room(db, p, s):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Only the session's team, Owners and Admins can see its documents and queries",
        )
    return s


def _writable(s: WorkSession) -> None:
    if s.closed_at is not None:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "This session is closed. Its resources are kept as they are"
        )


def _mine_or_manager(p: Principal, s: WorkSession, author: uuid.UUID | None) -> bool:
    return author == p.user_id or _can_manage(p, s)


def _link(s: WorkSession) -> str:
    return f"/sessions?id={s.id}"


def _iso(at: datetime | None) -> str | None:
    return at.isoformat() if at else None


def _clean_name(raw: str) -> str:
    name = "".join(ch for ch in raw if ch >= " " and ch not in '\\/:*?"<>|').strip(" .")
    return name[:200]


def _context(s: WorkSession, file_id: uuid.UUID) -> str:
    return f"{s.workspace_id}:session-file:{file_id}"


async def _file(db: AsyncSession, s: WorkSession, file_id: uuid.UUID) -> SessionFile:
    f = await db.get(SessionFile, file_id)
    if f is None or f.session_id != s.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Document not found")
    return f


async def _query(db: AsyncSession, s: WorkSession, query_id: uuid.UUID) -> SessionQuery:
    q = await db.get(SessionQuery, query_id)
    if q is None or q.session_id != s.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Query not found")
    return q


# ── reading ───────────────────────────────────────────────────────────────
async def _used(db: AsyncSession, workspace_id: uuid.UUID) -> int:
    total = await db.execute(
        select(func.coalesce(func.sum(SessionFile.size), 0)).where(
            SessionFile.workspace_id == workspace_id
        )
    )
    return int(total.scalar_one() or 0)


def _file_out(
    f: SessionFile, names: dict[str, str], p: Principal, s: WorkSession
) -> dict[str, Any]:
    return {
        "id": str(f.id),
        "kind": f.kind,
        "name": f.name,
        "size": f.size,
        "url": f.url,
        "note": f.note,
        "by": names.get(str(f.created_by), "Former member") if f.created_by else "",
        "at": _iso(f.created_at),
        "can_delete": s.closed_at is None and _mine_or_manager(p, s, f.created_by),
    }


@router.get("/{session_id}/resources")
async def resources(session_id: uuid.UUID, db: Db, p: Read) -> dict[str, Any]:
    s = await _open(db, p, session_id)
    files = list(
        (
            await db.execute(
                select(SessionFile)
                .where(SessionFile.session_id == s.id)
                .order_by(SessionFile.created_at.desc())
            )
        ).scalars()
    )
    queries = list(
        (
            await db.execute(
                select(SessionQuery)
                .where(SessionQuery.session_id == s.id)
                # open ones first, then the most recent
                .order_by(SessionQuery.status != "open", SessionQuery.created_at.desc())
            )
        ).scalars()
    )
    replies: dict[uuid.UUID, list[SessionQueryReply]] = {q.id: [] for q in queries}
    if queries:
        for r in (
            await db.execute(
                select(SessionQueryReply)
                .where(SessionQueryReply.query_id.in_(replies))
                .order_by(SessionQueryReply.created_at)
            )
        ).scalars():
            replies[r.query_id].append(r)
    ids = {str(x) for x in [*(f.created_by for f in files), *(q.created_by for q in queries)] if x}
    ids |= {str(q.resolved_by) for q in queries if q.resolved_by}
    ids |= {str(r.created_by) for rs in replies.values() for r in rs if r.created_by}
    names = await tracker.people_names(db, ids)

    def who(user: uuid.UUID | None) -> str:
        return names.get(str(user), "Former member") if user else ""

    open_ = s.closed_at is None
    return {
        "files": [_file_out(f, names, p, s) for f in files],
        "queries": [
            {
                "id": str(q.id),
                "title": q.title,
                "body": q.body,
                "status": q.status,
                "by": who(q.created_by),
                "mine": q.created_by == p.user_id,
                "at": _iso(q.created_at),
                "resolved_by": who(q.resolved_by),
                "resolved_at": _iso(q.resolved_at),
                "can_manage": open_ and _mine_or_manager(p, s, q.created_by),
                "replies": [
                    {
                        "id": str(r.id),
                        "body": r.body,
                        "by": who(r.created_by),
                        "mine": r.created_by == p.user_id,
                        "at": _iso(r.created_at),
                        "can_delete": open_ and _mine_or_manager(p, s, r.created_by),
                    }
                    for r in replies[q.id]
                ],
            }
            for q in queries
        ],
        "can_add": open_,
        "max_file": FILE_MAX,
        "used": await _used(db, p.workspace_id),
        "quota": QUOTA,
    }


# ── documents and links ───────────────────────────────────────────────────
async def _read_body(request: Request) -> bytes:
    too_big = HTTPException(
        status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
        f"Files can be up to {FILE_MAX // 1024 // 1024} MB",
    )
    if int(request.headers.get("content-length") or 0) > FILE_MAX:
        raise too_big
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > FILE_MAX:
            raise too_big
    return bytes(data)


async def _record(
    db: AsyncSession, p: Principal, action: str, s: WorkSession, f: SessionFile
) -> None:
    await AuditService(db, p.workspace_id).record(
        action=action,
        entity_type="session",
        entity_id=s.id,
        actor_id=p.user_id,
        after={"file": f.name, "kind": f.kind},
    )


@router.post("/{session_id}/files", status_code=status.HTTP_201_CREATED)
async def upload(
    session_id: uuid.UUID,
    request: Request,
    db: Db,
    p: Read,
    name: Annotated[str, Query(min_length=1, max_length=255)],
    note: Annotated[str | None, Query(max_length=500)] = None,
) -> dict[str, Any]:
    s = await _open(db, p, session_id)
    _writable(s)
    cleaned = _clean_name(name)
    if not cleaned:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "That file name can't be used")
    data = await _read_body(request)
    if not data:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "That file is empty")
    # one upload at a time per workspace, so two can't both squeeze under the quota
    await db.execute(select(Workspace.id).where(Workspace.id == p.workspace_id).with_for_update())
    if await _used(db, p.workspace_id) + len(data) > QUOTA:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            f"Session documents are full ({QUOTA // 1024 // 1024} MB). Remove some first",
        )
    file_id = uuid.uuid4()
    wrapped, ciphertext = seal_file(data, context=_context(s, file_id))
    f = SessionFile(
        id=file_id,
        workspace_id=p.workspace_id,
        created_by=p.user_id,
        session_id=s.id,
        kind="file",
        name=cleaned,
        size=len(data),
        sha256=hashlib.sha256(data).hexdigest(),
        note=(note or "").strip() or None,
        wrapped_key=wrapped,
    )
    db.add(f)
    await db.flush()
    db.add(SessionFileBlob(file_id=file_id, ciphertext=ciphertext))
    await db.flush()
    await db.refresh(f)
    await _record(db, p, "session.file_added", s, f)
    return _file_out(f, await tracker.people_names(db, {str(p.user_id)}), p, s)


class LinkIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    url: str = Field(min_length=1, max_length=2000)
    note: str | None = Field(default=None, max_length=500)

    @field_validator("url")
    @classmethod
    def _web_address(cls, value: str) -> str:
        value = value.strip()
        parts = urlsplit(value)
        if parts.scheme not in ("http", "https") or not parts.netloc:
            raise ValueError("Enter a web address starting with http:// or https://")
        return value


@router.post("/{session_id}/links", status_code=status.HTTP_201_CREATED)
async def add_link(session_id: uuid.UUID, payload: LinkIn, db: Db, p: Read) -> dict[str, Any]:
    s = await _open(db, p, session_id)
    _writable(s)
    f = SessionFile(
        workspace_id=p.workspace_id,
        created_by=p.user_id,
        session_id=s.id,
        kind="link",
        name=payload.name.strip(),
        url=payload.url,
        note=(payload.note or "").strip() or None,
    )
    db.add(f)
    await db.flush()
    await db.refresh(f)
    await _record(db, p, "session.link_added", s, f)
    return _file_out(f, await tracker.people_names(db, {str(p.user_id)}), p, s)


@router.get("/{session_id}/files/{file_id}/content")
async def download(session_id: uuid.UUID, file_id: uuid.UUID, db: Db, p: Read) -> Response:
    s = await _open(db, p, session_id)
    f = await _file(db, s, file_id)
    if f.kind != "file" or f.wrapped_key is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That is a link, not a document")
    sealed = (
        await db.execute(select(SessionFileBlob.ciphertext).where(SessionFileBlob.file_id == f.id))
    ).scalar_one()
    try:
        data = open_file(f.wrapped_key, sealed, context=_context(s, f.id))
    except VaultError as exc:
        raise HTTPException(
            status.HTTP_500_INTERNAL_SERVER_ERROR, "This document couldn't be opened"
        ) from exc
    return Response(
        content=data,
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(f.name, safe='')}",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
            "Content-Security-Policy": "sandbox; default-src 'none'",
        },
    )


@router.delete("/{session_id}/files/{file_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_file(session_id: uuid.UUID, file_id: uuid.UUID, db: Db, p: Read) -> None:
    s = await _open(db, p, session_id)
    _writable(s)
    f = await _file(db, s, file_id)
    if not _mine_or_manager(p, s, f.created_by):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Only whoever added it, or whoever runs the session, can remove it",
        )
    await _record(db, p, "session.file_removed", s, f)
    await db.delete(f)
    await db.flush()


# ── queries ───────────────────────────────────────────────────────────────
class QueryIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    body: str | None = Field(default=None, max_length=5000)


class QueryPatch(BaseModel):
    status: str = Field(pattern=r"^(open|resolved)$")


class ReplyIn(BaseModel):
    body: str = Field(min_length=1, max_length=5000)


async def _repliers(db: AsyncSession, q: SessionQuery) -> set[uuid.UUID]:
    rows = await db.execute(
        select(SessionQueryReply.created_by).where(SessionQueryReply.query_id == q.id)
    )
    return {u for u in rows.scalars() if u}


async def _name(db: AsyncSession, p: Principal) -> str:
    return (await tracker.people_names(db, {str(p.user_id)})).get(str(p.user_id), "Someone")


@router.post("/{session_id}/queries", status_code=status.HTTP_201_CREATED)
async def ask(
    session_id: uuid.UUID, payload: QueryIn, background: BackgroundTasks, db: Db, p: Read
) -> dict[str, Any]:
    s = await _open(db, p, session_id)
    _writable(s)
    q = SessionQuery(
        workspace_id=p.workspace_id,
        created_by=p.user_id,
        session_id=s.id,
        title=payload.title.strip(),
        body=(payload.body or "").strip() or None,
    )
    db.add(q)
    await db.flush()
    await nt.notify(
        db,
        workspace_id=p.workspace_id,
        users=[s.created_by],
        category="task",
        event="session.query_raised",
        title=f"New query in {s.name}: {q.title}",
        body=f"{await _name(db, p)} asked this in the session.",
        link=_link(s),
        entity_id=q.id,
        actor=p.user_id,
    )
    background.add_task(nt.deliver_soon)
    return {"id": str(q.id), "status": q.status}


@router.patch("/{session_id}/queries/{query_id}")
async def set_status(
    session_id: uuid.UUID,
    query_id: uuid.UUID,
    payload: QueryPatch,
    background: BackgroundTasks,
    db: Db,
    p: Read,
) -> dict[str, Any]:
    s = await _open(db, p, session_id)
    _writable(s)
    q = await _query(db, s, query_id)
    if not _mine_or_manager(p, s, q.created_by):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Only whoever asked it, or whoever runs the session, can do that",
        )
    if payload.status != q.status:
        q.status = payload.status
        resolved = payload.status == "resolved"
        q.resolved_by = p.user_id if resolved else None
        q.resolved_at = datetime.now(UTC) if resolved else None
        await db.flush()
        if resolved:
            await nt.notify(
                db,
                workspace_id=p.workspace_id,
                users=[q.created_by],
                category="task",
                event="session.query_resolved",
                title=f"Your query was resolved: {q.title}",
                body=f"{await _name(db, p)} marked it resolved in {s.name}.",
                link=_link(s),
                entity_id=q.id,
                actor=p.user_id,
            )
            background.add_task(nt.deliver_soon)
    return {"id": str(q.id), "status": q.status}


@router.delete("/{session_id}/queries/{query_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_query(session_id: uuid.UUID, query_id: uuid.UUID, db: Db, p: Read) -> None:
    s = await _open(db, p, session_id)
    _writable(s)
    q = await _query(db, s, query_id)
    if not _mine_or_manager(p, s, q.created_by):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Only whoever asked it, or whoever runs the session, can delete it",
        )
    await db.delete(q)
    await db.flush()


@router.post("/{session_id}/queries/{query_id}/replies", status_code=status.HTTP_201_CREATED)
async def reply(
    session_id: uuid.UUID,
    query_id: uuid.UUID,
    payload: ReplyIn,
    background: BackgroundTasks,
    db: Db,
    p: Read,
) -> dict[str, Any]:
    s = await _open(db, p, session_id)
    _writable(s)
    q = await _query(db, s, query_id)
    earlier = await _repliers(db, q)
    r = SessionQueryReply(
        workspace_id=p.workspace_id, created_by=p.user_id, query_id=q.id, body=payload.body.strip()
    )
    db.add(r)
    await db.flush()
    await nt.notify(
        db,
        workspace_id=p.workspace_id,
        users={q.created_by, *earlier},
        category="task",
        event="session.query_replied",
        title=f"New reply: {q.title}",
        body=f"{await _name(db, p)} replied in {s.name}: {r.body[:280]}",
        link=_link(s),
        entity_id=q.id,
        actor=p.user_id,
    )
    background.add_task(nt.deliver_soon)
    return {"id": str(r.id)}


@router.delete(
    "/{session_id}/queries/{query_id}/replies/{reply_id}", status_code=status.HTTP_204_NO_CONTENT
)
async def remove_reply(
    session_id: uuid.UUID, query_id: uuid.UUID, reply_id: uuid.UUID, db: Db, p: Read
) -> None:
    s = await _open(db, p, session_id)
    _writable(s)
    q = await _query(db, s, query_id)
    r = await db.get(SessionQueryReply, reply_id)
    if r is None or r.query_id != q.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Reply not found")
    if not _mine_or_manager(p, s, r.created_by):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Only its author, or whoever runs the session, can delete it"
        )
    await db.delete(r)
    await db.flush()


__all__ = ["router"]
