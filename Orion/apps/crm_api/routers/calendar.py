"""Calendar routes, with Google Calendar + Meet.

    GET    /api/v1/calendar/events?start=&end=     events in a range                      tasks:read
    POST   /api/v1/calendar/events                 create (+ Google event & Meet link)    tasks:write
    PATCH  /api/v1/calendar/events/{id}            update (Google follows)                tasks:write
    DELETE /api/v1/calendar/events/{id}            delete (Google cancels, emails guests) tasks:write
    GET    /api/v1/calendar/team                   workspace members, for invites         tasks:read
    GET    /api/v1/calendar/google                 connection status                      tasks:read
    GET    /api/v1/calendar/google/authorize       start Google sign-in                   integrations:write
    POST   /api/v1/calendar/google/callback        finish it: tokens -> vault             integrations:write
    DELETE /api/v1/calendar/google                 disconnect (tokens revoked + deleted)  integrations:write
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, EmailStr, Field, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from apps.crm_api.models.calendar_event import CalendarEvent
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.rate_limit import shared_limiter
from shared.auth_rbac.service import Principal
from shared.db.models.integration_connection import IntegrationConnection
from shared.db.models.user import User
from shared.db.session import get_session
from shared.integrations import google_calendar as gc

router = APIRouter(prefix="/api/v1/calendar", tags=["calendar"])
Db = Annotated[AsyncSession, Depends(get_session)]
Read = Annotated[Principal, Depends(require_permission("tasks", "read"))]
Write = Annotated[Principal, Depends(require_permission("tasks", "write"))]
Connect = Annotated[Principal, Depends(require_permission("integrations", "write"))]
KINDS = {"meeting", "call", "task", "review", "other"}


# ── schemas ───────────────────────────────────────────────────────────────
class EventIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    kind: str = "meeting"
    account: str | None = Field(default=None, max_length=200)
    location: str | None = Field(default=None, max_length=300)
    notes: str | None = Field(default=None, max_length=5000)
    start_at: datetime
    end_at: datetime
    invitees: list[EmailStr] = Field(default_factory=list, max_length=100)
    google_meet: bool = True

    @model_validator(mode="after")
    def _check(self) -> EventIn:
        if self.kind not in KINDS:
            raise ValueError(f"kind must be one of {sorted(KINDS)}")
        if self.start_at.tzinfo is None or self.end_at.tzinfo is None:
            raise ValueError("start_at and end_at need a timezone")
        if self.end_at <= self.start_at:
            raise ValueError("end_at must be after start_at")
        if self.end_at - self.start_at > timedelta(days=1):
            raise ValueError("an event can last at most a day")
        return self


class EventOut(BaseModel):
    id: uuid.UUID
    title: str
    kind: str
    account: str | None
    location: str | None
    notes: str | None
    start_at: datetime
    end_at: datetime
    invitees: list[str]
    meet_url: str | None
    google_html_link: str | None
    synced_to_google: bool
    warning: str | None = None


class CallbackIn(BaseModel):
    code: str = Field(min_length=1, max_length=2000)
    state: str = Field(min_length=1, max_length=2000)
    redirect_uri: str = Field(min_length=1, max_length=500)


def _out(e: CalendarEvent, warning: str | None = None) -> EventOut:
    return EventOut(id=e.id, title=e.title, kind=e.kind, account=e.account, location=e.location, notes=e.notes,
                    start_at=e.start_at, end_at=e.end_at, invitees=list(e.invitees or []), meet_url=e.meet_url,
                    google_html_link=e.google_html_link, synced_to_google=bool(e.google_event_id), warning=warning)


# ── Google connection helpers ─────────────────────────────────────────────
async def _connection(db: AsyncSession, ws: uuid.UUID) -> IntegrationConnection | None:
    return (await db.execute(select(IntegrationConnection).where(
        IntegrationConnection.workspace_id == ws, IntegrationConnection.provider == gc.PROVIDER))).scalar_one_or_none()


async def _access_token(db: AsyncSession, conn: IntegrationConnection) -> str:
    creds = gc.unseal(conn.encrypted_credential)  # type: ignore[arg-type]
    try:
        creds, changed = await run_in_threadpool(gc.fresh, creds)
    except gc.GoogleError as exc:
        conn.status, conn.last_check_ok, conn.last_error = "error", False, str(exc)
        await db.flush()
        raise
    if changed:
        conn.encrypted_credential = gc.seal(creds)
    return creds.access_token


async def _google(db: AsyncSession, ws: uuid.UUID) -> tuple[IntegrationConnection, str] | None:
    conn = await _connection(db, ws)
    if conn is None or not conn.encrypted_credential or not gc.configured():
        return None
    return conn, await _access_token(db, conn)


def _event_kw(e: CalendarEvent, with_meet: bool) -> dict[str, Any]:
    return {"title": e.title, "start": e.start_at, "end": e.end_at, "notes": e.notes, "location": e.location,
            "invitees": list(e.invitees or []), "with_meet": with_meet}


async def _record_google_result(db: AsyncSession, conn: IntegrationConnection, ok: bool, error: str | None) -> None:
    conn.last_check_at, conn.last_check_ok, conn.last_error = datetime.now(UTC), ok, error
    if ok:
        conn.status = "connected"
    await db.flush()


# ── events ────────────────────────────────────────────────────────────────
@router.get("/events", response_model=list[EventOut])
async def list_events(db: Db, p: Read, start: Annotated[datetime, Query()], end: Annotated[datetime, Query()]) -> list[EventOut]:
    if end <= start or end - start > timedelta(days=100):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Pick a range of at most 100 days")
    rows = (await db.execute(select(CalendarEvent).where(
        CalendarEvent.workspace_id == p.workspace_id, CalendarEvent.start_at < end, CalendarEvent.end_at > start,
    ).order_by(CalendarEvent.start_at).limit(1000))).scalars().all()
    return [_out(e) for e in rows]


@router.post("/events", response_model=EventOut, status_code=status.HTTP_201_CREATED)
async def create_event(payload: EventIn, db: Db, p: Write) -> EventOut:
    e = CalendarEvent(workspace_id=p.workspace_id, created_by=p.user_id, title=payload.title.strip(), kind=payload.kind,
                      account=payload.account, location=payload.location, notes=payload.notes, start_at=payload.start_at,
                      end_at=payload.end_at, invitees=sorted({str(i).lower() for i in payload.invitees}))
    db.add(e)
    await db.flush()
    warning = None
    try:
        g = await _google(db, p.workspace_id)
        if g:
            conn, token = g
            res = await run_in_threadpool(gc.create_event, token, **_event_kw(e, payload.google_meet))
            e.google_event_id, e.google_html_link, e.meet_url = res["id"], res["html_link"], res["meet_url"]
            if e.meet_url and not e.location:
                e.location = "Google Meet"
            await _record_google_result(db, conn, True, None)
        elif payload.google_meet:
            warning = "Saved in ORION only — connect Google Calendar to add a Meet link and email invites"
    except gc.GoogleError as exc:
        warning = f"Saved in ORION, but not on Google: {exc}"
    await db.commit()
    await db.refresh(e)
    return _out(e, warning)


async def _get(db: AsyncSession, ws: uuid.UUID, event_id: uuid.UUID) -> CalendarEvent:
    e = await db.get(CalendarEvent, event_id)
    if e is None or e.workspace_id != ws:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
    return e


@router.patch("/events/{event_id}", response_model=EventOut)
async def update_event(event_id: uuid.UUID, payload: EventIn, db: Db, p: Write) -> EventOut:
    e = await _get(db, p.workspace_id, event_id)
    e.title, e.kind, e.account, e.location, e.notes = payload.title.strip(), payload.kind, payload.account, payload.location, payload.notes
    e.start_at, e.end_at = payload.start_at, payload.end_at
    e.invitees = sorted({str(i).lower() for i in payload.invitees})
    warning = None
    try:
        g = await _google(db, p.workspace_id)
        if g:
            conn, token = g
            add_meet = payload.google_meet and not e.meet_url
            if e.google_event_id:
                res = await run_in_threadpool(gc.update_event, token, e.google_event_id, **_event_kw(e, add_meet))
            else:
                res = await run_in_threadpool(gc.create_event, token, **_event_kw(e, payload.google_meet))
            e.google_event_id, e.google_html_link = res["id"], res["html_link"]
            e.meet_url = res["meet_url"] or e.meet_url
            await _record_google_result(db, conn, True, None)
        elif e.google_event_id:
            warning = "Updated in ORION only — Google Calendar is no longer connected"
    except gc.GoogleError as exc:
        warning = f"Updated in ORION, but not on Google: {exc}"
    await db.commit()
    await db.refresh(e)
    return _out(e, warning)


@router.delete("/events/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_event(event_id: uuid.UUID, db: Db, p: Write) -> None:
    e = await _get(db, p.workspace_id, event_id)
    if e.google_event_id:
        try:
            g = await _google(db, p.workspace_id)
            if g:
                await run_in_threadpool(gc.delete_event, g[1], e.google_event_id)
        except gc.GoogleError as exc:
            raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Couldn't cancel it on Google: {exc}") from exc
    await db.delete(e)
    await db.commit()


@router.get("/team")
async def team(db: Db, p: Read) -> list[dict[str, str]]:
    rows = (await db.execute(select(User.email, User.full_name).where(
        User.workspace_id == p.workspace_id, User.is_active.is_(True)).order_by(User.email))).all()
    return [{"email": r.email, "name": r.full_name or r.email} for r in rows]


# ── Google connection ─────────────────────────────────────────────────────
@router.get("/google")
async def google_status(db: Db, p: Read) -> dict[str, Any]:
    conn = await _connection(db, p.workspace_id)
    connected = bool(conn and conn.encrypted_credential)
    return {"configured": gc.configured(), "connected": connected,
            "account": conn.external_account if connected and conn else None,
            "status": conn.status if conn else None, "last_error": conn.last_error if conn else None}


@router.get("/google/authorize")
async def google_authorize(p: Connect, redirect_uri: Annotated[str, Query(max_length=500)]) -> dict[str, str]:
    try:
        state = gc.make_state(p.workspace_id, p.user_id, redirect_uri)
        return {"url": gc.authorization_url(state, redirect_uri)}
    except gc.NotConfiguredError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc


@router.post("/google/callback")
async def google_callback(payload: CallbackIn, db: Db, p: Connect) -> dict[str, Any]:
    try:
        nonce = gc.read_state(payload.state, p.workspace_id, p.user_id, payload.redirect_uri)
        if not await shared_limiter().once(f"google-oauth:{nonce}", ttl_seconds=gc.STATE_TTL + 60):
            raise gc.GoogleError("This connection link was already used — start again")
        creds, email, scopes = await run_in_threadpool(gc.exchange_code, payload.code, payload.redirect_uri)
    except gc.NotConfiguredError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
    except gc.GoogleError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
    conn = await _connection(db, p.workspace_id)
    if conn is None:
        conn = IntegrationConnection(workspace_id=p.workspace_id, provider=gc.PROVIDER, created_by=p.user_id)
        db.add(conn)
    now = datetime.now(UTC)
    conn.encrypted_credential, conn.external_account, conn.scopes = gc.seal(creds), email or None, scopes
    conn.status, conn.connected_at, conn.last_check_at, conn.last_check_ok, conn.last_error = "connected", now, now, True, None
    await db.commit()
    return {"connected": True, "account": email}


@router.delete("/google", status_code=status.HTTP_204_NO_CONTENT)
async def google_disconnect(db: Db, p: Connect) -> None:
    conn = await _connection(db, p.workspace_id)
    if conn is None:
        return
    if conn.encrypted_credential:
        await run_in_threadpool(gc.revoke, gc.unseal(conn.encrypted_credential))
    await db.delete(conn)
    await db.commit()
