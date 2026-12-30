"""Calendar routes, with Google Calendar + Meet.

    GET    /api/v1/calendar/events?start=&end=     events in a range                      tasks:read
    POST   /api/v1/calendar/events                 create (+ Google event & Meet link)    tasks:write
                                                   with `repeats`: one event per date
    PATCH  /api/v1/calendar/events/{id}            update one date (Google follows)       tasks:write
    GET    /api/v1/calendar/events/{id}            one event, for links to it             tasks:read
    DELETE /api/v1/calendar/events/{id}            delete (Google cancels, emails guests) tasks:write
                                                   ?following=true: and the series' later dates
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

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from pydantic import BaseModel, EmailStr, Field, model_validator
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from apps.crm_api.models.calendar_event import CalendarEvent
from apps.crm_api.models.people_ops import Notification
from apps.crm_api.models.team import SyncRoom
from apps.crm_api.services import meetings, notices
from apps.crm_api.services.series import MAX_DATES, Occurrence, check_repeats, check_span
from apps.crm_api.services import notify as nt
from apps.crm_api.services.syncup import visible_rooms
from shared.auth_rbac import levels
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.rate_limit import shared_limiter
from shared.auth_rbac.service import Principal
from shared.db.models.integration_connection import IntegrationConnection
from shared.db.models.user import User
from shared.db.session import get_session
from shared.integrations import google_calendar as gc
from shared.integrations import zoom as zm

router = APIRouter(prefix="/api/v1/calendar", tags=["calendar"])
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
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
    all_day: bool = False
    #: The later dates of a repeating meeting (create only); start_at/end_at is the first.
    repeats: list[Occurrence] = Field(default_factory=list, max_length=MAX_DATES - 1)

    @model_validator(mode="after")
    def _check(self) -> EventIn:
        if self.kind not in KINDS:
            raise ValueError(f"kind must be one of {sorted(KINDS)}")
        check_span(self.start_at, self.end_at, self.all_day)
        check_repeats(self.start_at, self.repeats, self.all_day)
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
    room_id: uuid.UUID | None = None
    all_day: bool = False
    series_id: uuid.UUID | None = None
    #: The caller's part in it: "organiser" (they made it), "invited" (their
    #: email is on it) or None (it is someone else's, on the shared calendar).
    your_role: str | None = None
    #: How many events the request made (more than 1 for a series).
    count: int = 1
    warning: str | None = None


class CallbackIn(BaseModel):
    code: str = Field(min_length=1, max_length=2000)
    state: str = Field(min_length=1, max_length=2000)
    redirect_uri: str = Field(min_length=1, max_length=500)


def _role(e: CalendarEvent, viewer: Principal) -> str | None:
    if e.created_by == viewer.user_id:
        return "organiser"
    if viewer.email.lower() in {i.lower() for i in e.invitees or []}:
        return "invited"
    return None


def _out(
    e: CalendarEvent, viewer: Principal, warning: str | None = None, count: int = 1
) -> EventOut:
    return EventOut(
        id=e.id, title=e.title, kind=e.kind, account=e.account, location=e.location,
        notes=e.notes, start_at=e.start_at, end_at=e.end_at, invitees=list(e.invitees or []),
        meet_url=e.meet_url, google_html_link=e.google_html_link,
        synced_to_google=bool(e.google_event_id), room_id=e.room_id, all_day=bool(e.all_day),
        series_id=e.series_id, your_role=_role(e, viewer), count=count, warning=warning,
    )


# ── events ────────────────────────────────────────────────────────────────
# A Sync-up meeting (room_id set) is listed only for people who can open its
# room, and is changed in Sync-up — where its invitees come from the room —
# never here.
@router.get("/events", response_model=list[EventOut])
async def list_events(db: Db, p: Read, start: Annotated[datetime, Query()], end: Annotated[datetime, Query()]) -> list[EventOut]:
    if end <= start or end - start > timedelta(days=100):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Pick a range of at most 100 days")
    rows = (await db.execute(select(CalendarEvent).where(
        CalendarEvent.workspace_id == p.workspace_id, CalendarEvent.start_at < end, CalendarEvent.end_at > start,
        or_(CalendarEvent.room_id.is_(None), CalendarEvent.room_id.in_(visible_rooms(p))),
    ).order_by(CalendarEvent.start_at).limit(1000))).scalars().all()
    return [_out(e, p) for e in rows]


@router.get("/events/{event_id}", response_model=EventOut)
async def one_event(event_id: uuid.UUID, db: Db, p: Read) -> EventOut:
    """One event, for a link that points at it (an invitation email, an alert)."""
    e = (await db.execute(select(CalendarEvent).where(
        CalendarEvent.id == event_id, CalendarEvent.workspace_id == p.workspace_id,
        or_(CalendarEvent.room_id.is_(None), CalendarEvent.room_id.in_(visible_rooms(p))),
    ))).scalar_one_or_none()
    if e is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
    return _out(e, p)


@router.post("/events", response_model=EventOut, status_code=status.HTTP_201_CREATED)
async def create_event(payload: EventIn, db: Db, p: Write, background: BackgroundTasks) -> EventOut:
    """A meeting, or with `repeats` a series: one event per date, sharing a series_id.
    Invitees get one email for the whole series, listing its dates."""
    spans = [(payload.start_at, payload.end_at), *((r.start_at, r.end_at) for r in payload.repeats)]
    series = uuid.uuid4() if len(spans) > 1 else None
    invitees = sorted({str(i).lower() for i in payload.invitees})
    made: list[CalendarEvent] = []
    warning: str | None = None
    for start_at, end_at in spans:
        e = CalendarEvent(workspace_id=p.workspace_id, created_by=p.user_id, title=payload.title.strip(),
                          kind=payload.kind, account=payload.account, location=payload.location, notes=payload.notes,
                          start_at=start_at, end_at=end_at, invitees=invitees, all_day=payload.all_day,
                          series_id=series)
        db.add(e)
        await db.flush()
        # Google emails guests about the first date only; the rest still reach their calendars.
        w = await meetings.publish(db, p.workspace_id, e, google_meet=payload.google_meet, new=True, notify=not made)
        warning = warning or w
        made.append(e)
    first = made[0]
    await notices.meeting_changed(db, p.workspace_id, actor=p.user_id, event_id=first.id, before=None,
                                  after=notices.snapshot(first), repeats=[e.start_at for e in made[1:]])
    await db.commit()
    background.add_task(nt.deliver_soon)
    await db.refresh(first)
    return _out(first, p, warning, len(made))


async def _get(db: AsyncSession, ws: uuid.UUID, event_id: uuid.UUID) -> CalendarEvent:
    e = await db.get(CalendarEvent, event_id)
    if e is None or e.workspace_id != ws:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
    if e.room_id is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "This is a Sync-up meeting — change it in its Sync-up capsule")
    return e


class InviteOut(BaseModel):
    email: str
    name: str | None
    #: sent, pending (queued or retrying), failed, skipped (email off), or
    #: none (not an ORION user, so no ORION email or alert goes to them)
    status: str
    sent_at: datetime | None
    reason: str | None


#: Notices that put a meeting into someone's calendar (the newest one counts).
_INVITE_EVENTS = ("meeting.invited", "meeting.rescheduled", "meeting.updated", "meeting.scheduled")


@router.get("/events/{event_id}/invites", response_model=list[InviteOut])
async def event_invites(event_id: uuid.UUID, db: Db, p: Read) -> list[InviteOut]:
    """Who the invite reached: one row per invitee. For the organiser and Managers up."""
    e = await db.get(CalendarEvent, event_id)
    if e is None or e.workspace_id != p.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
    if e.room_id is not None:
        seen = await db.scalar(select(visible_rooms(p).where(SyncRoom.id == e.room_id).exists()))
        if not seen:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
    if e.created_by != p.user_id and p.level < levels.MANAGER:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the organiser and managers see who got the invite")
    emails = sorted({str(i).lower() for i in (e.invitees or [])})
    users = {
        u.email.lower(): u
        for u in (
            await db.execute(select(User).where(User.workspace_id == p.workspace_id, func.lower(User.email).in_(emails)))
        ).scalars()
    }
    latest: dict[uuid.UUID, Notification] = {}
    if users:
        rows = (await db.execute(
            select(Notification)
            .where(
                Notification.workspace_id == p.workspace_id,
                Notification.entity_id == e.id,
                Notification.event.in_(_INVITE_EVENTS),
                Notification.user_id.in_([u.id for u in users.values()]),
            )
            .order_by(Notification.created_at)
        )).scalars()
        for n in rows:
            latest[n.user_id] = n  # ordered oldest first: the newest wins
    out: list[InviteOut] = []
    for email in emails:
        user = users.get(email)
        n = latest.get(user.id) if user else None
        if user is None:
            out.append(InviteOut(email=email, name=None, status="none", sent_at=None,
                                 reason="Not in this workspace, so ORION doesn't email them"))
        elif n is None:
            out.append(InviteOut(email=email, name=user.full_name, status="none", sent_at=None,
                                 reason="No invite was queued"))
        else:
            reason = None
            if n.email_status == "failed":
                reason = "The mail server didn't accept it"
            elif n.email_status == "skipped":
                reason = "They turned off meeting emails"
            elif n.email_status == "pending" and n.attempts:
                reason = "Trying again shortly"
            out.append(InviteOut(email=email, name=user.full_name, status=n.email_status, sent_at=n.sent_at, reason=reason))
    return out


@router.patch("/events/{event_id}", response_model=EventOut)
async def update_event(event_id: uuid.UUID, payload: EventIn, db: Db, p: Write, background: BackgroundTasks) -> EventOut:
    e = await _get(db, p.workspace_id, event_id)
    if payload.repeats:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "A meeting's dates are set when it's created")
    before = notices.snapshot(e)
    e.all_day = payload.all_day
    e.title, e.kind, e.account, e.location, e.notes = payload.title.strip(), payload.kind, payload.account, payload.location, payload.notes
    e.start_at, e.end_at = payload.start_at, payload.end_at
    e.invitees = sorted({str(i).lower() for i in payload.invitees})
    warning = await meetings.publish(db, p.workspace_id, e, google_meet=payload.google_meet, new=False)
    await notices.meeting_changed(db, p.workspace_id, actor=p.user_id, event_id=e.id, before=before, after=notices.snapshot(e))
    await db.commit()
    background.add_task(nt.deliver_soon)
    await db.refresh(e)
    return _out(e, p, warning)


@router.delete("/events/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_event(
    event_id: uuid.UUID, db: Db, p: Write, background: BackgroundTasks,
    following: Annotated[bool, Query()] = False,
) -> None:
    """Delete one date; with following=true, also the later dates of its series."""
    e = await _get(db, p.workspace_id, event_id)
    doomed = [e]
    if following and e.series_id is not None:
        doomed = list((await db.execute(select(CalendarEvent).where(
            CalendarEvent.workspace_id == p.workspace_id, CalendarEvent.series_id == e.series_id,
            CalendarEvent.room_id.is_(None), CalendarEvent.start_at >= e.start_at,
        ).order_by(CalendarEvent.start_at))).scalars())
    before = notices.snapshot(e)
    try:
        for d in doomed:
            await meetings.cancel(db, p.workspace_id, d)
    except meetings.ProviderError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Couldn't cancel it: {exc}") from exc
    await notices.meeting_changed(db, p.workspace_id, actor=p.user_id, event_id=e.id, before=before, after=None,
                                  repeats=[d.start_at for d in doomed if d.id != e.id])
    for d in doomed:
        await db.delete(d)
    await db.commit()
    background.add_task(nt.deliver_soon)


@router.get("/team")
async def team(db: Db, p: Read) -> list[dict[str, str]]:
    rows = (await db.execute(select(User.email, User.full_name).where(
        User.workspace_id == p.workspace_id, User.is_active.is_(True)).order_by(User.email))).all()
    return [{"email": r.email, "name": r.full_name or r.email} for r in rows]


# ── Google connection ─────────────────────────────────────────────────────
@router.get("/google")
async def google_status(db: Db, p: Read) -> dict[str, Any]:
    conn = await meetings.connection(db, p.workspace_id)
    connected = bool(conn and conn.encrypted_credential)
    return {"configured": gc.configured(), "connected": connected,
            "account": conn.external_account if connected and conn else None,
            "status": conn.status if conn else None, "last_error": conn.last_error if conn else None,
            # False: connected before ORION could open Meet rooms; reconnecting grants it.
            "instant_join": bool(connected and conn and gc.MEET_SCOPE in (conn.scopes or []))}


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
    conn = await meetings.connection(db, p.workspace_id)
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
    conn = await meetings.connection(db, p.workspace_id)
    if conn is None:
        return
    if conn.encrypted_credential:
        await run_in_threadpool(gc.revoke, gc.unseal(conn.encrypted_credential))
    await db.delete(conn)
    await db.commit()


# ── Zoom connection (Sync-up meetings) ────────────────────────────────────
@router.get("/zoom")
async def zoom_status(db: Db, p: Read) -> dict[str, Any]:
    conn = await meetings.connection(db, p.workspace_id, zm.PROVIDER)
    connected = bool(conn and conn.encrypted_credential)
    return {
        "configured": zm.configured(),
        "connected": connected,
        "account": conn.external_account if connected and conn else None,
        "status": conn.status if conn else None,
        "last_error": conn.last_error if conn else None,
    }


@router.get("/zoom/authorize")
async def zoom_authorize(
    p: Connect, redirect_uri: Annotated[str, Query(max_length=500)]
) -> dict[str, str]:
    try:
        state = zm.make_state(p.workspace_id, p.user_id, redirect_uri)
        return {"url": zm.authorization_url(state, redirect_uri)}
    except zm.NotConfiguredError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc


@router.post("/zoom/callback")
async def zoom_callback(payload: CallbackIn, db: Db, p: Connect) -> dict[str, Any]:
    try:
        nonce = zm.read_state(payload.state, p.workspace_id, p.user_id, payload.redirect_uri)
        if not await shared_limiter().once(f"zoom-oauth:{nonce}", ttl_seconds=zm.STATE_TTL + 60):
            raise zm.ZoomError("This connection link was already used — start again")
        creds, email = await run_in_threadpool(zm.exchange_code, payload.code, payload.redirect_uri)
    except zm.NotConfiguredError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
    except zm.ZoomError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
    conn = await meetings.connection(db, p.workspace_id, zm.PROVIDER)
    if conn is None:
        conn = IntegrationConnection(
            workspace_id=p.workspace_id, provider=zm.PROVIDER, created_by=p.user_id
        )
        db.add(conn)
    now = datetime.now(UTC)
    conn.encrypted_credential, conn.external_account = zm.seal(creds), email or None
    conn.status, conn.connected_at, conn.last_check_at = "connected", now, now
    conn.last_check_ok, conn.last_error = True, None
    await db.commit()
    return {"connected": True, "account": email}


@router.delete("/zoom", status_code=status.HTTP_204_NO_CONTENT)
async def zoom_disconnect(db: Db, p: Connect) -> None:
    conn = await meetings.connection(db, p.workspace_id, zm.PROVIDER)
    if conn is None:
        return
    if conn.encrypted_credential:
        await run_in_threadpool(zm.revoke, zm.unseal(conn.encrypted_credential))
    await db.delete(conn)
    await db.commit()
