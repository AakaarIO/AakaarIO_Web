"""Agreements: a Word document to be signed by people in the company.

    POST   /api/v1/agreements                     upload one and ask people to sign (Admin, Owner)
    GET    /api/v1/agreements                     those I was asked to sign; all of them for Admins
    GET    /api/v1/agreements/{id}                who was asked, who has signed
    GET    /api/v1/agreements/{id}/file           the document, exactly as uploaded
    GET    /api/v1/agreements/{id}/signatures     the drawn signatures, as images
    POST   /api/v1/agreements/{id}/check          does the document name me? (asks Nova if the exact search didn't)
    POST   /api/v1/agreements/{id}/sign           my signature: once, and only while it is open
    POST   /api/v1/agreements/{id}/close          stop taking signatures now (Admin, Owner)
    GET    /api/v1/agreements/{id}/signed-copy    the document with a page of signatures added
    PATCH  /api/v1/agreements/{id}                its title, who is asked, 24 more hours (Admin, Owner)
    DELETE /api/v1/agreements/{id}                remove it, signatures and all (Admin, Owner)

The rules are the point. The document itself can't be replaced or edited after
upload: an Admin or Owner can change what is around it (its title, who is asked,
how long it stays open) or remove the whole agreement, never its text.
The only thing anyone can add is their own signature: once, only if they were
asked, only while it is open (24 hours), and it can't be changed or taken back.
And only someone the document itself names may sign it: their signature goes
beside their name (services/agreement_match.py).
"""

from __future__ import annotations

import base64
import hashlib
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any
from urllib.parse import quote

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
from pydantic import BaseModel, Field
from sqlalchemy import delete as sa_delete
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.agreement import Agreement, AgreementBlob, AgreementSigner
from apps.crm_api.models.people_ops import Notification
from apps.crm_api.models.team import Team, TeamMember
from apps.crm_api.services import agreement_docx as docx
from apps.crm_api.services import agreement_match as match
from apps.crm_api.services import notify as nt
from shared.audit.service import AuditService
from shared.auth_rbac import levels
from shared.auth_rbac.dependencies import get_current_principal
from shared.auth_rbac.service import Principal
from shared.db.models.user import User
from shared.db.session import get_session
from shared.security.vault import VaultError, open_file, seal_file

router = APIRouter(prefix="/api/v1/agreements", tags=["agreements"])

Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
Me = Annotated[Principal, Depends(get_current_principal)]

OPEN_FOR = timedelta(hours=24)
MAX_SIGNERS = 500


def _admin(p: Principal) -> None:
    if p.level < levels.ADMIN:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only an Admin or Owner can do this")


def _state(a: Agreement, signed: int, total: int, now: datetime) -> str:
    if total and signed >= total:
        return "complete"
    return "open" if now < a.closes_at else "closed"


def _row(a: Agreement, signed: int, total: int, mine: AgreementSigner | None, now: datetime) -> dict[str, Any]:
    return {
        "id": str(a.id), "title": a.title, "file_name": a.file_name, "size": a.size, "sha256": a.sha256,
        "audience": a.audience, "created_at": a.created_at.isoformat(), "closes_at": a.closes_at.isoformat(),
        "state": _state(a, signed, total, now), "signed": signed, "total": total,
        "asked_me": mine is not None, "my_signed_at": mine.signed_at.isoformat() if mine and mine.signed_at else None,
        # yes: the document names me; no: it doesn't; unknown: the exact search found nothing and Nova hasn't looked yet
        "names_me": None if mine is None else "yes" if mine.mention else "no" if mine.mention_by == "none" else "unknown",
    }  # fmt: skip


async def _counts(db: AsyncSession, ids: list[uuid.UUID]) -> dict[uuid.UUID, tuple[int, int]]:
    if not ids:
        return {}
    rows = await db.execute(
        select(AgreementSigner.agreement_id, func.count(AgreementSigner.signed_at), func.count())
        .where(AgreementSigner.agreement_id.in_(ids))
        .group_by(AgreementSigner.agreement_id)
    )
    return {i: (s, t) for i, s, t in rows}


async def _one(db: AsyncSession, p: Principal, agreement_id: uuid.UUID, *, lock: bool = False) -> tuple[Agreement, AgreementSigner | None]:
    """An agreement I may see: one I was asked to sign, or any of them for an
    Admin or Owner. To anyone else it doesn't exist."""
    a = await db.get(Agreement, agreement_id, with_for_update=lock)
    if a is None or a.workspace_id != p.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Agreement not found")
    mine = (
        await db.execute(
            select(AgreementSigner).where(AgreementSigner.agreement_id == a.id, AgreementSigner.user_id == p.user_id)
        )
    ).scalar_one_or_none()
    if mine is None and p.level < levels.ADMIN:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Agreement not found")
    return a, mine


async def _bytes(db: AsyncSession, a: Agreement) -> bytes:
    sealed = (await db.execute(select(AgreementBlob.ciphertext).where(AgreementBlob.agreement_id == a.id))).scalar_one()
    try:
        data = open_file(a.wrapped_key, sealed, context=f"{a.workspace_id}:agreement:{a.id}")
    except VaultError as exc:
        raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, "This document couldn't be opened") from exc
    if hashlib.sha256(data).hexdigest() != a.sha256:  # it is not what was signed
        raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, "This document failed its integrity check")
    return data


def _download(data: bytes, name: str) -> Response:
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(name, safe='')}",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
        },
    )


def _clean(raw: str, most: int) -> str:
    return " ".join("".join(ch for ch in raw if ch >= " " and ch not in '\\/:*?"<>|').split())[:most].strip(" .")


@router.get("")
async def list_agreements(db: Db, p: Me) -> dict[str, Any]:
    now = datetime.now(UTC)
    mine = {
        s.agreement_id: s
        for s in (await db.execute(select(AgreementSigner).where(AgreementSigner.user_id == p.user_id))).scalars()
    }
    q = select(Agreement).where(Agreement.workspace_id == p.workspace_id).order_by(Agreement.created_at.desc()).limit(200)
    if p.level < levels.ADMIN:
        q = q.where(Agreement.id.in_(list(mine) or [uuid.uuid4()]))
    rows = (await db.execute(q)).scalars().all()
    counts = await _counts(db, [a.id for a in rows])
    return {
        "can_upload": p.level >= levels.ADMIN,
        "items": [_row(a, *counts.get(a.id, (0, 0)), mine.get(a.id), now) for a in rows],
    }


@router.post("", status_code=status.HTTP_201_CREATED)
async def upload(
    request: Request, background: BackgroundTasks, db: Db, p: Me,
    title: Annotated[str, Query(min_length=1, max_length=200)],
    file_name: Annotated[str, Query(min_length=1, max_length=200)],
    audience: Annotated[str, Query(pattern="^(everyone|team|people)$")] = "everyone",
    team_id: uuid.UUID | None = None,
    people: Annotated[str, Query(max_length=20_000)] = "",
) -> dict[str, Any]:  # fmt: skip
    """The body is the .docx itself. Everyone asked is told at once, in ORION and
    by email, and has 24 hours."""
    _admin(p)
    name, heading = _clean(file_name, 200), " ".join(title.split())[:200]
    if not name.lower().endswith(".docx") or not heading:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Upload a Word document (.docx) and give it a title")
    if int(request.headers.get("content-length") or 0) > docx.MAX_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, f"Agreements can be up to {docx.MAX_BYTES // 1024 // 1024} MB")
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > docx.MAX_BYTES:
            raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, f"Agreements can be up to {docx.MAX_BYTES // 1024 // 1024} MB")
    try:
        docx.check(bytes(data))
    except docx.NotADocument as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc

    active = select(User.id, User.full_name, User.email).where(User.workspace_id == p.workspace_id, User.is_active.is_(True))
    if audience == "team":
        team = await db.get(Team, team_id) if team_id else None
        if team is None or team.workspace_id != p.workspace_id:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Choose a team")
        active = active.where(User.id.in_(select(TeamMember.user_id).where(TeamMember.team_id == team.id)))
        words = f"{team.name} team"
    elif audience == "people":
        try:
            ids = {uuid.UUID(x) for x in people.split(",") if x.strip()}
        except ValueError as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Choose who should sign") from exc
        active = active.where(User.id.in_(ids or [uuid.uuid4()]))
        words = ""
    else:
        words = "Everyone"
    asked = (await db.execute(active.order_by(User.full_name).limit(MAX_SIGNERS + 1))).all()
    if not asked:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Nobody would be asked to sign. Choose who should sign")
    if len(asked) > MAX_SIGNERS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"One agreement can go to {MAX_SIGNERS} people at most")
    words = words or ("1 person" if len(asked) == 1 else f"{len(asked)} people")
    lines = docx.paragraphs(bytes(data))
    named = {uid: match.exact(lines, full or "") for uid, full, _ in asked}

    now, agreement_id = datetime.now(UTC), uuid.uuid4()
    wrapped, ciphertext = seal_file(bytes(data), context=f"{p.workspace_id}:agreement:{agreement_id}")
    a = Agreement(
        id=agreement_id, workspace_id=p.workspace_id, created_by=p.user_id, title=heading, file_name=name,
        size=len(data), sha256=hashlib.sha256(data).hexdigest(), wrapped_key=wrapped,
        closes_at=now + OPEN_FOR, audience=words, created_at=now,
    )  # fmt: skip
    db.add(a)
    await db.flush()
    db.add(AgreementBlob(workspace_id=p.workspace_id, created_by=p.user_id, agreement_id=a.id, ciphertext=ciphertext))
    db.add_all(
        AgreementSigner(
            workspace_id=p.workspace_id, created_by=p.user_id, agreement_id=a.id, user_id=uid, name=(full or email)[:200],
            mention=named[uid], mention_by="exact" if named[uid] else None,
        )
        for uid, full, email in asked
    )  # fmt: skip
    me = await db.get_one(User, p.user_id)
    await nt.notify(
        db, workspace_id=p.workspace_id, users={uid for uid, _, _ in asked}, category="team", event="agreement.sign",
        title=f"Please sign: {heading}"[:200],
        body=(
            f"{me.full_name or me.email} has uploaded an agreement for you to sign in ORION. "
            "Signing is open for 24 hours from now and closes after that. Open it to read the document and sign."
        ),
        facts=[("Agreement", heading), ("Document", name), ("Asked by", me.full_name or me.email),
               ("Sign by", f"{a.closes_at:%d %b %Y, %H:%M} UTC")],
        link=f"/agreements?open={a.id}", entity_id=a.id, dedupe_key=f"agreement:{a.id}:sign", actor=p.user_id,
    )  # fmt: skip
    await AuditService(db, p.workspace_id).record(
        action="agreement.uploaded", entity_type="agreement", entity_id=a.id, actor_id=p.user_id,
        after={"title": heading, "file": name, "sha256": a.sha256, "asked": len(asked), "audience": words},
    )  # fmt: skip
    await db.commit()
    background.add_task(nt.deliver_soon)  # the emails go now, not when the worker next looks
    mine = next((True for uid, _, _ in asked if uid == p.user_id), False)
    return {**_row(a, 0, len(asked), None, now), "asked_me": mine, "named": sum(1 for v in named.values() if v)}


@router.get("/{agreement_id}")
async def read(agreement_id: uuid.UUID, db: Db, p: Me) -> dict[str, Any]:
    a, mine = await _one(db, p, agreement_id)
    signers = (
        await db.execute(
            select(AgreementSigner).where(AgreementSigner.agreement_id == a.id)
            .order_by(AgreementSigner.signed_at.asc().nulls_last(), AgreementSigner.name)
        )
    ).scalars().all()  # fmt: skip
    by = await db.get(User, a.created_by) if a.created_by else None
    signed = sum(1 for s in signers if s.signed_at)
    return {
        **_row(a, signed, len(signers), mine, datetime.now(UTC)),
        "uploaded_by": (by.full_name or by.email) if by else "",
        "can_manage": p.level >= levels.ADMIN,
        "signers": [
            {"user_id": str(s.user_id), "name": s.name, "signed_at": s.signed_at.isoformat() if s.signed_at else None,
             "kind": s.kind, "typed_name": s.typed_name, "me": s.user_id == p.user_id,
             "mention": s.mention, "names": "yes" if s.mention else "no" if s.mention_by == "none" else "unknown"}
            for s in signers
        ],
    }  # fmt: skip


@router.get("/{agreement_id}/file")
async def file(agreement_id: uuid.UUID, db: Db, p: Me) -> Response:
    a, _ = await _one(db, p, agreement_id)
    return _download(await _bytes(db, a), a.file_name)


@router.get("/{agreement_id}/signatures")
async def signatures(agreement_id: uuid.UUID, db: Db, p: Me) -> dict[str, str]:
    """The drawn signatures, by person, as PNG data."""
    a, _ = await _one(db, p, agreement_id)
    rows = await db.execute(
        select(AgreementSigner.user_id, AgreementSigner.image).where(
            AgreementSigner.agreement_id == a.id, AgreementSigner.image.is_not(None)
        )
    )
    return {str(uid): "data:image/png;base64," + base64.b64encode(image).decode() for uid, image in rows}


async def _named(db: AsyncSession, a: Agreement, mine: AgreementSigner) -> str | None:
    """The signer's name as the document writes it. The exact search ran at upload;
    if it found nothing, Nova reads the lines that come close, once."""
    if mine.mention or mine.mention_by == "none":
        return mine.mention
    lines = docx.paragraphs(await _bytes(db, a))
    user = await db.get_one(User, mine.user_id)
    found = match.exact(lines, user.full_name or mine.name)
    by = "exact"
    if not found:
        found, by = await match.ask_nova(a.workspace_id, lines, user.full_name or mine.name, user.email), "nova"
    mine.mention, mine.mention_by = found, by if found else "none"
    return found


NOT_NAMED = "This agreement doesn't name you, so you can't sign it. Only the people it names can."


@router.post("/{agreement_id}/check")
async def check(agreement_id: uuid.UUID, db: Db, p: Me) -> dict[str, Any]:
    """Does the document name me? Asked before the signing box opens."""
    a, mine = await _one(db, p, agreement_id)
    if mine is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You weren't asked to sign this agreement")
    found = await _named(db, a, mine)
    await db.commit()
    return {"named": bool(found), "mention": found, "by": mine.mention_by}


class SignIn(BaseModel):
    kind: str = Field(pattern="^(drawn|typed)$")
    #: typed: the name as they wrote it
    name: str = Field("", max_length=80)
    #: drawn: a PNG, as a data URL
    image: str = Field("", max_length=200_000)
    #: They must say so: "I have read this agreement and I sign it."
    agreed: bool = False


@router.post("/{agreement_id}/sign")
async def sign(
    agreement_id: uuid.UUID, payload: SignIn, request: Request, background: BackgroundTasks, db: Db, p: Me
) -> dict[str, Any]:
    a, _ = await _one(db, p, agreement_id, lock=True)  # locked: two signatures can't race
    mine = (
        await db.execute(
            select(AgreementSigner)
            .where(AgreementSigner.agreement_id == a.id, AgreementSigner.user_id == p.user_id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    now = datetime.now(UTC)
    if mine is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You weren't asked to sign this agreement")
    if mine.signed_at is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "You have already signed this. A signature can't be changed")
    if now >= a.closes_at:
        raise HTTPException(status.HTTP_409_CONFLICT, "Signing has closed for this agreement")
    mention = await _named(db, a, mine)
    if not mention:
        await db.commit()  # what was found out is kept, so Nova isn't asked again
        raise HTTPException(status.HTTP_403_FORBIDDEN, NOT_NAMED)
    if not payload.agreed:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Confirm that you have read the agreement")
    image: bytes | None = None
    typed: str | None = None
    if payload.kind == "drawn":
        head, _, raw = payload.image.partition(",")
        try:
            image = base64.b64decode(raw, validate=True) if head == "data:image/png;base64" else b""
            docx.png_size(image)
        except (ValueError, docx.NotADocument) as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "That signature couldn't be read. Please draw it again") from exc
    else:
        typed = " ".join(payload.name.split())
        if len(typed) < 2 or not any(ch.isalpha() for ch in typed):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Type your name to sign")
        if not match.is_own_name(typed, mine.name, mention):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Sign with your own name, as the agreement writes it: {mention}")
    mine.signed_at, mine.kind, mine.typed_name, mine.image = now, payload.kind, typed, image
    mine.ip = (request.client.host if request.client else "")[:64] or None
    mine.user_agent = (request.headers.get("user-agent") or "")[:300] or None
    await db.flush()
    signed, total = (await _counts(db, [a.id]))[a.id]
    await AuditService(db, p.workspace_id).record(
        action="agreement.signed", entity_type="agreement", entity_id=a.id, actor_id=p.user_id,
        after={"title": a.title, "sha256": a.sha256, "kind": payload.kind, "signed": signed, "of": total,
               "named_as": mention, "found_by": mine.mention_by},
    )  # fmt: skip
    if signed >= total:
        await nt.notify(
            db, workspace_id=p.workspace_id, users={a.created_by}, category="team", event="agreement.complete",
            title=f"Everyone has signed: {a.title}"[:200], body=f"All {total} signatures are in.",
            link=f"/agreements?open={a.id}", entity_id=a.id, dedupe_key=f"agreement:{a.id}:complete",
        )  # fmt: skip
    await db.commit()
    if signed >= total:
        background.add_task(nt.deliver_soon)
    return {"signed": signed, "total": total, "signed_at": now.isoformat()}


@router.post("/{agreement_id}/close")
async def close(agreement_id: uuid.UUID, db: Db, p: Me) -> dict[str, Any]:
    _admin(p)
    a, _ = await _one(db, p, agreement_id, lock=True)
    now = datetime.now(UTC)
    if now < a.closes_at:
        a.closes_at = now
        await AuditService(db, p.workspace_id).record(
            action="agreement.closed", entity_type="agreement", entity_id=a.id, actor_id=p.user_id, after={"title": a.title}
        )
        await db.commit()
    return {"closes_at": a.closes_at.isoformat()}


@router.get("/{agreement_id}/signed-copy")
async def signed_copy(agreement_id: uuid.UUID, db: Db, p: Me) -> Response:
    a, _ = await _one(db, p, agreement_id)
    rows = (
        await db.execute(
            select(AgreementSigner).where(AgreementSigner.agreement_id == a.id)
            .order_by(AgreementSigner.signed_at.asc().nulls_last(), AgreementSigner.name)
        )
    ).scalars().all()  # fmt: skip
    done = [docx.Signed(s.name, s.signed_at, s.typed_name, s.image, s.mention) for s in rows if s.signed_at]
    if not done:
        raise HTTPException(status.HTTP_409_CONFLICT, "Nobody has signed yet")
    made = docx.signed_copy(await _bytes(db, a), a.title, a.sha256, done, [s.name for s in rows if not s.signed_at])
    return _download(made, a.file_name[:-5] + " (signed).docx")


class EditIn(BaseModel):
    title: str | None = Field(None, min_length=1, max_length=200)
    #: People to ask as well.
    add: list[uuid.UUID] = Field(default_factory=list, max_length=MAX_SIGNERS)
    #: People to stop asking. Someone who has signed can't be taken off.
    remove: list[uuid.UUID] = Field(default_factory=list, max_length=MAX_SIGNERS)
    #: Open it for 24 hours from now (again, if it had closed).
    extend: bool = False


@router.patch("/{agreement_id}")
async def edit(agreement_id: uuid.UUID, payload: EditIn, background: BackgroundTasks, db: Db, p: Me) -> dict[str, Any]:
    """What is around the document: its title, who is asked, how long it is open.
    There is no way here, or anywhere, to change the document or a signature."""
    _admin(p)
    a, _ = await _one(db, p, agreement_id, lock=True)
    now, did = datetime.now(UTC), {}
    rows = {s.user_id: s for s in (await db.execute(select(AgreementSigner).where(AgreementSigner.agreement_id == a.id))).scalars()}
    if payload.title is not None and " ".join(payload.title.split()) != a.title:
        heading = " ".join(payload.title.split())[:200]
        if not heading:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Give it a title")
        did["title"], a.title = [a.title, heading], heading
    gone = [rows[u] for u in dict.fromkeys(payload.remove) if u in rows]
    if any(s.signed_at for s in gone):
        raise HTTPException(status.HTTP_409_CONFLICT, "Someone who has signed can't be taken off. Their signature is part of the record")
    for s in gone:
        await db.delete(s)
        rows.pop(s.user_id)
    new = [u for u in dict.fromkeys(payload.add) if u not in rows]
    added: list[tuple[uuid.UUID, str | None, str]] = []
    if new:
        added = [tuple(r) for r in await db.execute(
            select(User.id, User.full_name, User.email).where(User.workspace_id == p.workspace_id, User.is_active.is_(True), User.id.in_(new))
        )]  # fmt: skip
        if len(rows) + len(added) > MAX_SIGNERS:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"One agreement can go to {MAX_SIGNERS} people at most")
        lines = docx.paragraphs(await _bytes(db, a))
        for uid, full, email in added:
            mention = match.exact(lines, full or "")
            db.add(AgreementSigner(
                workspace_id=p.workspace_id, created_by=p.user_id, agreement_id=a.id, user_id=uid, name=(full or email)[:200],
                mention=mention, mention_by="exact" if mention else None,
            ))  # fmt: skip
    if not rows and not added:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "At least one person has to be asked to sign")
    if gone or added:
        did["removed"], did["added"] = [s.name for s in gone], [(full or email) for _, full, email in added]
        total = len(rows) + len(added)
        a.audience = "1 person" if total == 1 else f"{total} people"
    if payload.extend:
        did["open_until"], a.closes_at = (now + OPEN_FOR).isoformat(), now + OPEN_FOR
    if not did:
        return await read(agreement_id, db, p)
    me = await db.get_one(User, p.user_id)
    asking = f"{me.full_name or me.email} asks you to sign this agreement in ORION."
    facts = [("Agreement", a.title), ("Document", a.file_name), ("Sign by", f"{a.closes_at:%d %b %Y, %H:%M} UTC")]
    if added and now < a.closes_at:
        await nt.notify(
            db, workspace_id=p.workspace_id, users={uid for uid, _, _ in added}, category="team", event="agreement.sign",
            title=f"Please sign: {a.title}"[:200], body=f"{asking} Open it to read the document and sign.", facts=facts,
            link=f"/agreements?open={a.id}", entity_id=a.id, dedupe_key=f"agreement:{a.id}:sign", actor=p.user_id,
        )  # fmt: skip
    if payload.extend:  # those still to sign hear that they have another day
        await nt.notify(
            db, workspace_id=p.workspace_id, users={u for u, s in rows.items() if not s.signed_at}, category="team",
            event="agreement.sign", title=f"24 more hours to sign: {a.title}"[:200],
            body=f"{asking} Signing is open again for 24 hours from now.", facts=facts,
            link=f"/agreements?open={a.id}", entity_id=a.id, dedupe_key=f"agreement:{a.id}:extended:{now:%Y%m%d%H%M%S}", actor=p.user_id,
        )  # fmt: skip
    await AuditService(db, p.workspace_id).record(
        action="agreement.edited", entity_type="agreement", entity_id=a.id, actor_id=p.user_id, after={"title": a.title, **did}
    )
    await db.commit()
    background.add_task(nt.deliver_soon)
    return await read(agreement_id, db, p)


@router.delete("/{agreement_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove(agreement_id: uuid.UUID, db: Db, p: Me) -> None:
    """Remove the whole agreement: the document, and every signature on it. The
    audit log keeps what it was and who had signed."""
    _admin(p)
    a, _ = await _one(db, p, agreement_id, lock=True)
    signed = (await db.execute(
        select(AgreementSigner.name).where(AgreementSigner.agreement_id == a.id, AgreementSigner.signed_at.is_not(None))
    )).scalars().all()  # fmt: skip
    await AuditService(db, p.workspace_id).record(
        action="agreement.removed", entity_type="agreement", entity_id=a.id, actor_id=p.user_id,
        before={"title": a.title, "file": a.file_name, "sha256": a.sha256, "signed_by": list(signed)[:200]},
    )  # fmt: skip
    await db.execute(sa_delete(Notification).where(Notification.entity_id == a.id, Notification.event.like("agreement.%")))
    await db.delete(a)
    await db.commit()


__all__ = ["router"]
