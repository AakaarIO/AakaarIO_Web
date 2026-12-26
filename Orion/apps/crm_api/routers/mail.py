"""The company inbox.

    GET    /api/v1/mail/mailbox                 is one connected, and how it is doing      Manager+
    PUT    /api/v1/mail/mailbox                 connect it (signs in first, changes nothing) Admin+
    DELETE /api/v1/mail/mailbox                 disconnect; the mail ORION read goes too   Admin+
    POST   /api/v1/mail/sync                    read new mail now                          Manager+
    GET    /api/v1/mail/messages                the mail, by tag or search                 Manager+
    GET    /api/v1/mail/messages/{id}           one email, with its reply                  Manager+
    POST   /api/v1/mail/messages/{id}/tag       inbox, spam or dummy                       Manager+
    POST   /api/v1/mail/messages/{id}/draft     write a reply: yours, or Nova's            Manager+
    GET    /api/v1/mail/replies                 replies waiting, or sent                   Manager+
    PATCH  /api/v1/mail/replies/{id}            edit a draft                               Manager+
    POST   /api/v1/mail/replies/{id}/send       send it from the mailbox                   Manager+
    POST   /api/v1/mail/replies/{id}/discard    throw the draft away                       Manager+

The mailbox itself is only read: nothing is marked, moved or deleted there.
No reply leaves without a person pressing Send.
"""

from __future__ import annotations

import asyncio
import uuid
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.mail import Mailbox, MailMessage, MailReply
from apps.crm_api.services import mail
from shared.audit.service import AuditService
from shared.auth_rbac import levels
from shared.auth_rbac.dependencies import get_current_principal
from shared.auth_rbac.service import Principal
from shared.db.models.user import User
from shared.db.session import get_session
from shared.integrations import gemini
from shared.integrations import mailbox as mb

router = APIRouter(prefix="/api/v1/mail", tags=["mail"])
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]


def _at_least(level: int, what: str) -> Any:
    async def check(p: Annotated[Principal, Depends(get_current_principal)]) -> Principal:
        if p.level < level:
            raise HTTPException(status.HTTP_403_FORBIDDEN, what)
        return p

    return Depends(check)


Reader = Annotated[Principal, _at_least(levels.MANAGER, "The company inbox is for Managers and above")]
Admin = Annotated[Principal, _at_least(levels.ADMIN, "Only an Admin or Owner connects the company inbox")]


# ── the mailbox ───────────────────────────────────────────────────────────
class MailboxIn(BaseModel):
    address: EmailStr
    display_name: str | None = Field(default=None, max_length=120)
    imap_host: str = Field(min_length=3, max_length=255)
    imap_port: int = Field(default=993, ge=1, le=65535)
    smtp_host: str = Field(min_length=3, max_length=255)
    smtp_port: int = Field(default=465, ge=1, le=65535)
    #: Usually the address itself.
    username: str | None = Field(default=None, max_length=320)
    #: An app password. Left out when changing other details: the saved one is kept.
    password: str | None = Field(default=None, min_length=1, max_length=500)

    @field_validator("imap_host", "smtp_host")
    @classmethod
    def _host(cls, v: str) -> str:
        v = v.strip().lower()
        if "/" in v or ":" in v or " " in v or "." not in v:
            raise ValueError("Give the server's name only, such as imap.gmail.com")
        return v


def _box_out(box: Mailbox | None, p: Principal) -> dict[str, Any]:
    if box is None:
        return {"connected": False, "can_connect": p.level >= levels.ADMIN}
    return {
        "connected": True,
        "can_connect": p.level >= levels.ADMIN,
        "address": box.address,
        "display_name": box.display_name,
        "imap_host": box.imap_host,
        "imap_port": box.imap_port,
        "smtp_host": box.smtp_host,
        "smtp_port": box.smtp_port,
        "username": box.username,
        "status": box.status,
        "last_check_at": box.last_check_at.isoformat() if box.last_check_at else None,
        "last_error": box.last_error,
    }


@router.get("/mailbox")
async def mailbox(db: Db, p: Reader) -> dict[str, Any]:
    return _box_out(await mail.company_box(db, p.workspace_id), p)


@router.put("/mailbox")
async def connect(payload: MailboxIn, db: Db, p: Admin) -> dict[str, Any]:
    box = await mail.company_box(db, p.workspace_id, lock=True)
    if box is None and not payload.password:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Give the mailbox's app password")
    username = (payload.username or str(payload.address)).strip()
    probe = Mailbox(
        workspace_id=p.workspace_id, address=str(payload.address).lower(), imap_host=payload.imap_host,
        imap_port=payload.imap_port, smtp_host=payload.smtp_host, smtp_port=payload.smtp_port,
        username=username, encrypted_password=box.encrypted_password if box else b"",
    )  # fmt: skip
    try:  # sign in first: a mailbox that can't be read is never saved
        await asyncio.to_thread(mb.check, mail.server_of(probe, payload.password))
    except mb.MailboxError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    new = box is None
    moved = box is not None and box.address != probe.address
    if box is None:
        box = Mailbox(workspace_id=p.workspace_id, created_by=p.user_id, owner_id=None, encrypted_password=b"")
        db.add(box)
    box.address, box.display_name = probe.address, (payload.display_name or "").strip() or None
    box.imap_host, box.imap_port = probe.imap_host, probe.imap_port
    box.smtp_host, box.smtp_port, box.username = probe.smtp_host, probe.smtp_port, username
    if payload.password:
        box.encrypted_password = mail.seal(payload.password)
    box.status, box.last_error = "connected", None
    if moved:  # another mailbox: its numbering starts over
        box.last_uid, box.uid_validity = 0, None
    await db.flush()
    await AuditService(db, p.workspace_id).record(
        action="mail.connected" if new else "mail.changed",
        entity_type="mailbox",
        entity_id=box.id,
        actor_id=p.user_id,
        after={"address": box.address, "imap": box.imap_host, "smtp": box.smtp_host},
    )
    await mail.sync(db, box)
    return _box_out(box, p)


@router.delete("/mailbox", status_code=status.HTTP_204_NO_CONTENT)
async def disconnect(db: Db, p: Admin) -> None:
    box = await mail.company_box(db, p.workspace_id, lock=True)
    if box is None:
        return
    await AuditService(db, p.workspace_id).record(
        action="mail.disconnected",
        entity_type="mailbox",
        entity_id=box.id,
        actor_id=p.user_id,
        before={"address": box.address},
    )
    await db.execute(delete(Mailbox).where(Mailbox.id == box.id))


@router.post("/sync")
async def sync_now(db: Db, p: Reader) -> dict[str, Any]:
    box = await mail.company_box(db, p.workspace_id, lock=True)
    if box is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "No mailbox is connected yet")
    new = await mail.sync(db, box)
    return {"new": new, **_box_out(box, p)}


# ── mail ──────────────────────────────────────────────────────────────────
def _reply_out(r: MailReply, names: dict[Any, str]) -> dict[str, Any]:
    return {
        "id": str(r.id),
        "message_id": str(r.message_id),
        "subject": r.subject,
        "body": r.body,
        "status": r.status,
        "written_by": r.written_by,
        "automation_name": r.automation_name,
        "sent_by": names.get(r.sent_by, "") if r.sent_by else "",
        "sent_at": r.sent_at.isoformat() if r.sent_at else None,
        "error": r.error,
        "updated_at": r.updated_at.isoformat() if r.updated_at else None,
    }


def _message_out(m: MailMessage, reply: dict[str, Any] | None = None, *, full: bool = False) -> dict[str, Any]:
    return {
        "id": str(m.id),
        "from_email": m.from_email,
        "from_name": m.from_name or "",
        "subject": m.subject or "(no subject)",
        "preview": " ".join(m.body.split())[:180],
        "received_at": m.received_at.isoformat(),
        "tag": m.tag,
        "tag_reason": m.tag_reason,
        "tagged_by": m.tagged_by,
        "reply": reply,
        **({"body": m.body, "to": m.to or ""} if full else {}),
    }


async def _names(db: AsyncSession, ws: uuid.UUID, ids: set[Any]) -> dict[Any, str]:
    ids = {i for i in ids if i}
    if not ids:
        return {}
    rows = await db.execute(select(User.id, User.full_name, User.email).where(User.workspace_id == ws, User.id.in_(ids)))
    return {r.id: r.full_name or r.email for r in rows}


async def _latest_replies(db: AsyncSession, p: Principal, ids: list[uuid.UUID]) -> dict[uuid.UUID, dict[str, Any]]:
    if not ids:
        return {}
    rows = (
        (
            await db.execute(
                select(MailReply)
                .where(MailReply.workspace_id == p.workspace_id, MailReply.message_id.in_(ids), MailReply.status != "discarded")
                .order_by(MailReply.created_at)
            )
        )
        .scalars()
        .all()
    )  # fmt: skip
    names = await _names(db, p.workspace_id, {r.sent_by for r in rows})
    return {r.message_id: _reply_out(r, names) for r in rows}  # the newest wins


@router.get("/messages")
async def messages(
    db: Db,
    p: Reader,
    tag: Annotated[Literal["inbox", "spam", "dummy", "hidden", "all"], Query()] = "inbox",
    q: Annotated[str | None, Query(max_length=120)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, Any]:
    where = [MailMessage.workspace_id == p.workspace_id]
    if tag == "hidden":
        where.append(MailMessage.tag.in_(("spam", "dummy")))
    elif tag != "all":
        where.append(MailMessage.tag == tag)
    if q and q.strip():
        like = "%" + q.strip().replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_") + "%"
        where.append(or_(MailMessage.subject.ilike(like), MailMessage.from_email.ilike(like), MailMessage.from_name.ilike(like), MailMessage.body.ilike(like)))  # fmt: skip
    rows = (
        (await db.execute(select(MailMessage).where(*where).order_by(MailMessage.received_at.desc()).limit(limit).offset(offset)))
        .scalars()
        .all()
    )  # fmt: skip
    counts = dict(
        (await db.execute(select(MailMessage.tag, func.count()).where(MailMessage.workspace_id == p.workspace_id).group_by(MailMessage.tag))).all()
    )  # fmt: skip
    waiting = (
        await db.execute(select(func.count()).select_from(MailReply).where(MailReply.workspace_id == p.workspace_id, MailReply.status == "draft"))
    ).scalar_one()  # fmt: skip
    replies = await _latest_replies(db, p, [m.id for m in rows])
    return {
        "messages": [_message_out(m, replies.get(m.id)) for m in rows],
        "counts": {"inbox": counts.get("inbox", 0), "spam": counts.get("spam", 0), "dummy": counts.get("dummy", 0), "waiting": waiting},
    }  # fmt: skip


async def _message(db: AsyncSession, p: Principal, message_id: uuid.UUID, *, lock: bool = False) -> MailMessage:
    q = select(MailMessage).where(MailMessage.id == message_id, MailMessage.workspace_id == p.workspace_id)
    m = (await db.execute(q.with_for_update() if lock else q)).scalar_one_or_none()
    if m is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Email not found")
    return m


@router.get("/messages/{message_id}")
async def message(message_id: uuid.UUID, db: Db, p: Reader) -> dict[str, Any]:
    m = await _message(db, p, message_id)
    return _message_out(m, (await _latest_replies(db, p, [m.id])).get(m.id), full=True)


class TagIn(BaseModel):
    tag: Literal["inbox", "spam", "dummy"]


@router.post("/messages/{message_id}/tag")
async def set_tag(message_id: uuid.UUID, payload: TagIn, db: Db, p: Reader) -> dict[str, Any]:
    m = await _message(db, p, message_id, lock=True)
    m.tag, m.tagged_by = payload.tag, "person"
    m.tag_reason = None if payload.tag == "inbox" else "Marked by a person"
    await db.flush()
    return _message_out(m, (await _latest_replies(db, p, [m.id])).get(m.id), full=True)


class DraftIn(BaseModel):
    #: Your own words. Left out: Nova writes it.
    body: str | None = Field(default=None, max_length=20_000)
    #: What Nova's reply should do ("say we'll call tomorrow").
    guidance: str | None = Field(default=None, max_length=1000)


@router.post("/messages/{message_id}/draft")
async def write_draft(message_id: uuid.UUID, payload: DraftIn, db: Db, p: Reader) -> dict[str, Any]:
    m = await _message(db, p, message_id, lock=True)
    if payload.body and payload.body.strip():
        body, by = payload.body.strip(), "person"
    else:
        if not gemini.configured():
            raise HTTPException(status.HTTP_409_CONFLICT, "Nova isn't set up on this server, so write the reply yourself")
        try:
            body, by = await mail.write_with_nova(m, payload.guidance or ""), "nova"
        except gemini.ModelError as exc:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
        if not body:
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Nova didn't write anything. Try again")
    reply = await mail.draft(db, m, body=body, written_by=by, created_by=p.user_id)
    return _reply_out(reply, {})


# ── replies ───────────────────────────────────────────────────────────────
@router.get("/replies")
async def replies(
    db: Db, p: Reader, state: Annotated[Literal["draft", "sent"], Query()] = "draft"
) -> dict[str, Any]:
    rows = (
        await db.execute(
            select(MailReply, MailMessage)
            .join(MailMessage, MailMessage.id == MailReply.message_id)
            .where(MailReply.workspace_id == p.workspace_id, MailReply.status == state)
            .order_by(MailReply.created_at.desc())
            .limit(100)
        )
    ).all()
    names = await _names(db, p.workspace_id, {r.sent_by for r, _ in rows})
    return {"replies": [{**_reply_out(r, names), "to": m.from_email, "to_name": m.from_name or "", "about": m.subject} for r, m in rows]}  # fmt: skip


async def _draft(db: AsyncSession, p: Principal, reply_id: uuid.UUID) -> MailReply:
    r = (
        await db.execute(
            select(MailReply).where(MailReply.id == reply_id, MailReply.workspace_id == p.workspace_id).with_for_update()
        )
    ).scalar_one_or_none()  # fmt: skip
    if r is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Reply not found")
    if r.status != "draft":
        raise HTTPException(status.HTTP_409_CONFLICT, f"This reply was already {r.status}")
    return r


class ReplyEdit(BaseModel):
    subject: str | None = Field(default=None, min_length=1, max_length=300)
    body: str | None = Field(default=None, min_length=1, max_length=20_000)


@router.patch("/replies/{reply_id}")
async def edit_reply(reply_id: uuid.UUID, payload: ReplyEdit, db: Db, p: Reader) -> dict[str, Any]:
    r = await _draft(db, p, reply_id)
    if payload.subject is not None:
        r.subject = " ".join(payload.subject.split())[:300]
    if payload.body is not None:
        r.body = payload.body.strip()
    await db.flush()
    await db.refresh(r)
    return _reply_out(r, {})


@router.post("/replies/{reply_id}/send")
async def send_reply(reply_id: uuid.UUID, db: Db, p: Reader) -> dict[str, Any]:
    r = await _draft(db, p, reply_id)
    m = await _message(db, p, r.message_id)
    box = (await db.execute(select(Mailbox).where(Mailbox.id == m.mailbox_id))).scalar_one_or_none()
    if box is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "The mailbox this email came from is no longer connected")
    if not r.body.strip():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "The reply is empty")
    try:
        await mail.send_reply(db, r, m, box, p.user_id)
    except mb.MailboxError as exc:
        await db.commit()  # keep why it failed on the draft
        code = status.HTTP_503_SERVICE_UNAVAILABLE if exc.again else status.HTTP_422_UNPROCESSABLE_ENTITY
        raise HTTPException(code, str(exc)) from exc
    await AuditService(db, p.workspace_id).record(
        action="mail.reply_sent",
        entity_type="mail_reply",
        entity_id=r.id,
        actor_id=p.user_id,
        after={"to": m.from_email, "subject": r.subject, "written_by": r.written_by, "at": datetime.now(UTC).isoformat()},
    )
    await db.refresh(r)
    return _reply_out(r, await _names(db, p.workspace_id, {r.sent_by}))


@router.post("/replies/{reply_id}/discard")
async def discard_reply(reply_id: uuid.UUID, db: Db, p: Reader) -> dict[str, Any]:
    r = await _draft(db, p, reply_id)
    r.status = "discarded"
    await db.flush()
    await db.refresh(r)
    return _reply_out(r, {})


__all__ = ["router"]
