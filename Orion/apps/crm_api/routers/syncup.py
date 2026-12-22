"""Sync-up: meeting rooms with access control.

All under /api/v1/syncup:

    GET    /rooms                        rooms you can open            syncup:read
    POST   /rooms                        create a room                 syncup:write
    PATCH  /rooms/{id}                   name, team, access, members   syncup:write + manage
    DELETE /rooms/{id}                   delete (meetings cancelled)   syncup:write + manage
    GET    /rooms/{id}/meetings          upcoming, past, or a date range (the week view)
    POST   /rooms/{id}/meetings          schedule (Meet + invites)     syncup:write + access
    PATCH  /rooms/{id}/meetings/{mid}    reschedule                    organiser or manager
    DELETE /rooms/{id}/meetings/{mid}    cancel                        organiser or manager
    POST   /rooms/{id}/meetings/{mid}/start  the link to open (host or join) syncup:read + access

A room nobody may open answers 404, not 403, so its existence isn't leaked.
Invitees are always worked out here from the room's members — a client can
narrow them to some members, never add outsiders.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.calendar_event import CalendarEvent
from apps.crm_api.models.team import SyncRoom, SyncRoomMember, Team
from apps.crm_api.routers import meeting_attendance
from apps.crm_api.services import meetings, notices
from apps.crm_api.services import notify as nt
from apps.crm_api.services.series import MAX_DATES, Occurrence, check_repeats, check_span
from apps.crm_api.services.syncup import (
    Access,
    room_access,
    room_user_ids,
    visible_rooms,
    workspace_users,
)
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/syncup", tags=["syncup"])
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
Read = Annotated[Principal, Depends(require_permission("syncup", "read"))]
Write = Annotated[Principal, Depends(require_permission("syncup", "write"))]
MAX_MEMBERS = 500


# ── schemas ───────────────────────────────────────────────────────────────
def _clean_name(v: str) -> str:
    v = " ".join(v.split())
    if not v:
        raise ValueError("name can't be blank")
    return v


class RoomIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=2000)
    team_id: uuid.UUID | None = None
    access: Literal["team", "members"] = "members"
    member_ids: list[uuid.UUID] = Field(default_factory=list, max_length=MAX_MEMBERS)

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        return _clean_name(v)

    @model_validator(mode="after")
    def _check(self) -> RoomIn:
        if self.access == "team" and self.team_id is None:
            raise ValueError("a capsule for the full team needs a team")
        self.member_ids = list(dict.fromkeys(self.member_ids))
        return self


class MeetingIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    agenda: str | None = Field(default=None, max_length=5000)
    start_at: datetime
    end_at: datetime
    attendee_ids: list[uuid.UUID] | None = Field(
        default=None, max_length=MAX_MEMBERS
    )  # None: everyone in the room
    video: Literal["google_meet", "zoom", "link", "none"] = "google_meet"
    video_url: str | None = Field(default=None, max_length=300)  # for "link"
    all_day: bool = False
    #: The later dates of a repeating meeting (create only); start_at/end_at is the first.
    repeats: list[Occurrence] = Field(default_factory=list, max_length=MAX_DATES - 1)

    @model_validator(mode="after")
    def _check(self) -> MeetingIn:
        if self.video == "link":
            url = urlsplit((self.video_url or "").strip())
            if url.scheme != "https" or not url.hostname or url.username or url.password:
                raise ValueError("video_url must be an https:// meeting link")
            self.video_url = url.geturl()
        else:
            self.video_url = None
        check_span(self.start_at, self.end_at, self.all_day)
        check_repeats(self.start_at, self.repeats, self.all_day)
        self.title = " ".join(self.title.split()) or "Meeting"
        return self


class PersonOut(BaseModel):
    id: uuid.UUID
    name: str
    email: str


class MeetingOut(BaseModel):
    id: uuid.UUID
    room_id: uuid.UUID
    title: str
    agenda: str | None
    start_at: datetime
    end_at: datetime
    invitees: list[str]
    video: str | None
    meet_url: str | None
    google_html_link: str | None
    synced_to_google: bool
    can_edit: bool
    all_day: bool = False
    series_id: uuid.UUID | None = None
    #: How many meetings the request made (more than 1 for a series).
    count: int = 1
    warning: str | None = None


class RoomOut(BaseModel):
    id: uuid.UUID
    name: str
    description: str | None
    access: str
    team: dict[str, str] | None
    members: list[PersonOut]
    can_manage: bool
    upcoming: int
    next_meeting: MeetingOut | None


# ── helpers ───────────────────────────────────────────────────────────────
async def _room(db: AsyncSession, p: Principal, room_id: uuid.UUID) -> tuple[SyncRoom, Access]:
    room = await db.get(SyncRoom, room_id)
    if room is None or room.workspace_id != p.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Capsule not found")
    access = await room_access(db, p, room)
    if not access.view:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Capsule not found")
    return room, access


def _need_manage(access: Access) -> None:
    if not access.manage:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Only the capsule's creator, a lead of its team or an admin can change this capsule",
        )


async def _team(db: AsyncSession, p: Principal, team_id: uuid.UUID | None) -> Team | None:
    if team_id is None:
        return None
    team = await db.get(Team, team_id)
    if team is None or team.workspace_id != p.workspace_id:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "That team isn't in this workspace"
        )
    return team


async def _check_people(db: AsyncSession, p: Principal, payload: RoomIn) -> None:
    """Members must be active users of this workspace. Runs before any write."""
    wanted = set() if payload.access == "team" else set(payload.member_ids)
    users = await workspace_users(db, p.workspace_id, wanted)
    unknown = [str(i) for i in wanted if i not in users]
    if unknown:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            f"Not members of this workspace: {', '.join(unknown[:5])}",
        )


async def _set_members(
    db: AsyncSession, p: Principal, room: SyncRoom, member_ids: list[uuid.UUID]
) -> None:
    """A `team` room follows its team, so it keeps no list of its own (checked first)."""
    wanted = set() if room.access == "team" else set(member_ids)
    current = {
        m.user_id: m
        for m in (
            await db.execute(select(SyncRoomMember).where(SyncRoomMember.room_id == room.id))
        ).scalars()
    }
    for uid, m in current.items():
        if uid not in wanted:
            await db.delete(m)
    for uid in wanted - current.keys():
        db.add(
            SyncRoomMember(
                workspace_id=p.workspace_id, created_by=p.user_id, room_id=room.id, user_id=uid
            )
        )
    await db.flush()


def _meeting_out(
    e: CalendarEvent, p: Principal, access: Access, warning: str | None = None, count: int = 1
) -> MeetingOut:
    return MeetingOut(
        id=e.id,
        room_id=e.room_id,
        title=e.title,
        agenda=e.notes,
        start_at=e.start_at,
        end_at=e.end_at,
        invitees=list(e.invitees or []),
        video=e.video,
        meet_url=e.meet_url,
        google_html_link=e.google_html_link,
        synced_to_google=bool(e.google_event_id),
        can_edit=access.manage or e.created_by == p.user_id,
        all_day=bool(e.all_day),
        series_id=e.series_id,
        count=count,
        warning=warning,
    )


async def _room_out(
    db: AsyncSession, p: Principal, room: SyncRoom, access: Access | None = None
) -> RoomOut:
    access = access or await room_access(db, p, room)
    users = await workspace_users(db, p.workspace_id, await room_user_ids(db, room))
    team = await db.get(Team, room.team_id) if room.team_id else None
    now = datetime.now(UTC)
    upcoming_q = select(CalendarEvent).where(
        CalendarEvent.room_id == room.id, CalendarEvent.end_at > now
    )
    upcoming = int(
        (await db.execute(select(func.count()).select_from(upcoming_q.subquery()))).scalar_one()
    )
    nxt = (
        await db.execute(upcoming_q.order_by(CalendarEvent.start_at).limit(1))
    ).scalar_one_or_none()
    return RoomOut(
        id=room.id,
        name=room.name,
        description=room.description,
        access=room.access,
        team={"id": str(team.id), "name": team.name} if team else None,
        members=sorted(
            (
                PersonOut(id=u.id, name=u.full_name or u.email, email=u.email)
                for u in users.values()
            ),
            key=lambda m: m.name.lower(),
        ),
        can_manage=access.manage,
        upcoming=upcoming,
        next_meeting=_meeting_out(nxt, p, access) if nxt else None,
    )


async def _invitees(
    db: AsyncSession, p: Principal, room: SyncRoom, attendee_ids: list[uuid.UUID] | None
) -> list[str]:
    members = await room_user_ids(db, room)
    chosen = members if attendee_ids is None else set(attendee_ids)
    outside = chosen - members
    if outside:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "Attendees must be members of this capsule"
        )
    users = await workspace_users(db, p.workspace_id, chosen | {p.user_id})
    return sorted({u.email.lower() for u in users.values()})


def _conflict(exc: IntegrityError) -> Exception:
    if "uq_sync_rooms_workspace_id_name" in str(exc.orig):
        return HTTPException(status.HTTP_409_CONFLICT, "A capsule with this name already exists")
    return exc


MAX_RANGE = timedelta(days=62)


async def _ensure_free(
    db: AsyncSession, room: SyncRoom, start: datetime, end: datetime, skip: uuid.UUID | None = None
) -> None:
    """A capsule is a meeting room: one meeting at a time. The capsule row is
    locked first, so two people booking the same slot at once can't both win."""
    await db.execute(select(SyncRoom.id).where(SyncRoom.id == room.id).with_for_update())
    q = select(CalendarEvent).where(
        CalendarEvent.room_id == room.id, CalendarEvent.start_at < end, CalendarEvent.end_at > start
    )
    if skip is not None:
        q = q.where(CalendarEvent.id != skip)
    clash = (await db.execute(q.order_by(CalendarEvent.start_at).limit(1))).scalar_one_or_none()
    if clash is not None:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"This capsule is already booked then by “{clash.title}”. Pick a free slot.",
        )


async def _video_and_calendar(
    db: AsyncSession, p: Principal, e: CalendarEvent, payload: MeetingIn, *, new: bool,
    notify: bool = True,
) -> str | None:
    """Set how people meet (switching cleans up the old video), then put the
    meeting on Google Calendar. Returns warnings for the user, or None."""
    warnings: list[str] = []
    before = e.video
    if payload.video != "zoom" and e.zoom_meeting_id:
        try:
            await meetings.drop_zoom(db, p.workspace_id, e)
        except meetings.ProviderError as exc:
            warnings.append(f"The old Zoom meeting is still on Zoom: {exc}")
            e.zoom_meeting_id = None
    if payload.video == "none":
        e.video, e.meet_url = None, None
    elif payload.video == "link":
        e.video, e.meet_url = "link", payload.video_url
    else:
        if before != payload.video:
            e.meet_url = None  # the old link belongs to the old video
        e.video = payload.video
        if payload.video == "zoom" and (w := await meetings.publish_zoom(db, p.workspace_id, e)):
            warnings.append(w)
    w = await meetings.publish(
        db, p.workspace_id, e, google_meet=payload.video == "google_meet", new=new, notify=notify
    )
    if w:
        warnings.append(w)
    return " · ".join(warnings) or None


async def _meeting(db: AsyncSession, room: SyncRoom, meeting_id: uuid.UUID) -> CalendarEvent:
    e = await db.get(CalendarEvent, meeting_id)
    if e is None or e.room_id != room.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Meeting not found")
    return e


# ── rooms ─────────────────────────────────────────────────────────────────
@router.get("/rooms", response_model=list[RoomOut])
async def list_rooms(db: Db, p: Read) -> list[RoomOut]:
    rooms = (
        await db.execute(
            select(SyncRoom).where(SyncRoom.id.in_(visible_rooms(p))).order_by(SyncRoom.name)
        )
    ).scalars()
    return [await _room_out(db, p, r) for r in rooms]


@router.post("/rooms", response_model=RoomOut, status_code=status.HTTP_201_CREATED)
async def create_room(payload: RoomIn, db: Db, p: Write) -> RoomOut:
    await _check_people(db, p, payload)
    await _team(db, p, payload.team_id)
    room = SyncRoom(
        workspace_id=p.workspace_id,
        created_by=p.user_id,
        name=payload.name,
        description=payload.description,
        team_id=payload.team_id,
        access=payload.access,
    )
    db.add(room)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise _conflict(exc) from exc
    await _set_members(db, p, room, payload.member_ids)
    await db.commit()
    return await _room_out(db, p, room)


@router.patch("/rooms/{room_id}", response_model=RoomOut)
async def update_room(room_id: uuid.UUID, payload: RoomIn, db: Db, p: Write) -> RoomOut:
    room, access = await _room(db, p, room_id)
    _need_manage(access)
    await _check_people(db, p, payload)
    await _team(db, p, payload.team_id)
    room.name, room.description, room.team_id, room.access = (
        payload.name,
        payload.description,
        payload.team_id,
        payload.access,
    )
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise _conflict(exc) from exc
    await _set_members(db, p, room, payload.member_ids)
    await db.commit()
    return await _room_out(db, p, room)


@router.delete("/rooms/{room_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_room(room_id: uuid.UUID, db: Db, p: Write) -> None:
    room, access = await _room(db, p, room_id)
    _need_manage(access)
    for e in (
        await db.execute(
            select(CalendarEvent).where(
                CalendarEvent.room_id == room.id, CalendarEvent.google_event_id.is_not(None)
            )
        )
    ).scalars():
        try:
            await meetings.cancel(db, p.workspace_id, e)
        except meetings.ProviderError:  # best effort: an outage must not block deleting it
            continue
    await db.delete(room)
    await db.commit()


# ── meetings ──────────────────────────────────────────────────────────────
@router.get("/rooms/{room_id}/meetings", response_model=list[MeetingOut])
async def list_meetings(
    room_id: uuid.UUID,
    db: Db,
    p: Read,
    when: Annotated[Literal["upcoming", "past"], Query()] = "upcoming",
    start: Annotated[datetime | None, Query()] = None,
    end: Annotated[datetime | None, Query()] = None,
) -> list[MeetingOut]:
    room, access = await _room(db, p, room_id)
    now = datetime.now(UTC)
    q = select(CalendarEvent).where(CalendarEvent.room_id == room.id)
    if start is not None or end is not None:
        if start is None or end is None or start.tzinfo is None or end.tzinfo is None:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                "start and end must both be set, with a timezone",
            )
        if not timedelta(0) < end - start <= MAX_RANGE:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                "end must be after start, at most 62 days later",
            )
        q = q.where(CalendarEvent.start_at < end, CalendarEvent.end_at > start).order_by(
            CalendarEvent.start_at
        )
    elif when == "upcoming":
        q = q.where(CalendarEvent.end_at > now).order_by(CalendarEvent.start_at)
    else:
        q = q.where(CalendarEvent.end_at <= now).order_by(CalendarEvent.start_at.desc())
    return [_meeting_out(e, p, access) for e in (await db.execute(q.limit(200))).scalars()]


@router.post(
    "/rooms/{room_id}/meetings", response_model=MeetingOut, status_code=status.HTTP_201_CREATED
)
async def schedule(
    room_id: uuid.UUID, payload: MeetingIn, db: Db, p: Write, background: BackgroundTasks
) -> MeetingOut:
    """One meeting, or with `repeats` one per date (a series). The capsule
    must be free at every date; invitees get one email listing them all."""
    room, access = await _room(db, p, room_id)
    _not_in_the_past(payload.start_at)
    invitees = await _invitees(db, p, room, payload.attendee_ids)
    spans = [(payload.start_at, payload.end_at), *((r.start_at, r.end_at) for r in payload.repeats)]
    for start_at, end_at in spans:
        await _ensure_free(db, room, start_at, end_at)
    series = uuid.uuid4() if len(spans) > 1 else None
    made: list[CalendarEvent] = []
    warning: str | None = None
    for start_at, end_at in spans:
        e = CalendarEvent(
            workspace_id=p.workspace_id,
            created_by=p.user_id,
            room_id=room.id,
            kind="meeting",
            title=payload.title,
            account=room.name,
            notes=payload.agenda,
            start_at=start_at,
            end_at=end_at,
            invitees=invitees,
            all_day=payload.all_day,
            series_id=series,
        )
        db.add(e)
        await db.flush()
        w = await _video_and_calendar(db, p, e, payload, new=True, notify=not made)
        warning = warning or w
        made.append(e)
    first = made[0]
    await notices.meeting_changed(
        db,
        p.workspace_id,
        actor=p.user_id,
        event_id=first.id,
        before=None,
        after=notices.snapshot(first),
        link="/sync-up",
        repeats=[e.start_at for e in made[1:]],
    )
    await db.commit()
    background.add_task(nt.deliver_soon)
    await db.refresh(first)
    return _meeting_out(first, p, access, warning, len(made))


def _not_in_the_past(start_at: datetime) -> None:
    """A meeting is an invitation, so it starts later than now (QA ORN-37).
    A few minutes' grace covers a form filled in just before the hour."""
    if start_at < datetime.now(UTC) - timedelta(minutes=5):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "Pick a time that hasn't passed yet"
        )


@router.patch("/rooms/{room_id}/meetings/{meeting_id}", response_model=MeetingOut)
async def reschedule(
    room_id: uuid.UUID,
    meeting_id: uuid.UUID,
    payload: MeetingIn,
    db: Db,
    p: Write,
    background: BackgroundTasks,
) -> MeetingOut:
    room, access = await _room(db, p, room_id)
    e = await _meeting(db, room, meeting_id)
    if not (access.manage or e.created_by == p.user_id):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Only the organiser or a capsule manager can change this meeting",
        )
    if payload.repeats:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "A meeting's dates are set when it's created"
        )
    if payload.start_at != e.start_at:
        _not_in_the_past(payload.start_at)  # moving it: only to a time still ahead
    before = notices.snapshot(e)
    e.all_day = payload.all_day
    invitees = await _invitees(db, p, room, payload.attendee_ids)
    await _ensure_free(db, room, payload.start_at, payload.end_at, skip=e.id)
    e.title, e.notes, e.start_at, e.end_at = (
        payload.title,
        payload.agenda,
        payload.start_at,
        payload.end_at,
    )
    e.invitees = invitees
    warning = await _video_and_calendar(db, p, e, payload, new=False)
    await notices.meeting_changed(
        db,
        p.workspace_id,
        actor=p.user_id,
        event_id=e.id,
        before=before,
        after=notices.snapshot(e),
        link="/sync-up",
    )
    await db.commit()
    background.add_task(nt.deliver_soon)
    await db.refresh(e)
    return _meeting_out(e, p, access, warning)


@router.delete("/rooms/{room_id}/meetings/{meeting_id}", status_code=status.HTTP_204_NO_CONTENT)
async def cancel_meeting(
    room_id: uuid.UUID,
    meeting_id: uuid.UUID,
    db: Db,
    p: Write,
    background: BackgroundTasks,
    following: Annotated[bool, Query()] = False,
) -> None:
    """Cancel one date; with following=true, also the later dates of its series."""
    room, access = await _room(db, p, room_id)
    e = await _meeting(db, room, meeting_id)
    if not (access.manage or e.created_by == p.user_id):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Only the organiser or a capsule manager can cancel this meeting",
        )
    doomed = [e]
    if following and e.series_id is not None:
        doomed = list(
            (
                await db.execute(
                    select(CalendarEvent)
                    .where(
                        CalendarEvent.room_id == room.id,
                        CalendarEvent.series_id == e.series_id,
                        CalendarEvent.start_at >= e.start_at,
                    )
                    .order_by(CalendarEvent.start_at)
                )
            ).scalars()
        )
    try:
        for d in doomed:
            await meetings.cancel(db, p.workspace_id, d)
    except meetings.ProviderError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Couldn't cancel it: {exc}") from exc
    await notices.meeting_changed(
        db,
        p.workspace_id,
        actor=p.user_id,
        event_id=e.id,
        before=notices.snapshot(e),
        after=None,
        link="/sync-up",
        repeats=[d.start_at for d in doomed if d.id != e.id],
    )
    for d in doomed:
        await db.delete(d)
    await db.commit()
    background.add_task(nt.deliver_soon)


class StartOut(BaseModel):
    url: str
    host: bool  # True: Zoom's host link (signs in as the host)
    video: str | None
    warning: str | None = None


@router.post("/rooms/{room_id}/meetings/{meeting_id}/start", response_model=StartOut)
async def start_meeting(room_id: uuid.UUID, meeting_id: uuid.UUID, db: Db, p: Read) -> StartOut:
    """The link to open now. The organiser and capsule managers get Zoom's host
    link (fetched fresh, never stored); everyone else with access gets the join link."""
    room, access = await _room(db, p, room_id)
    e = await _meeting(db, room, meeting_id)
    if e.end_at <= datetime.now(UTC):
        raise HTTPException(status.HTTP_409_CONFLICT, "This meeting has already ended")
    if not e.meet_url:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "This meeting has no video link yet — edit it to add one"
        )
    host = access.manage or e.created_by == p.user_id
    await meeting_attendance.count_join(db, p, e)  # ORION's Join button counts
    warning = None
    try:
        url = await meetings.start_link(db, p.workspace_id, e, host=host)
    except meetings.ProviderError as exc:
        url, warning = e.meet_url, f"Opened the join link — Zoom didn't give a host link: {exc}"
    await db.commit()  # a refreshed token is kept
    return StartOut(url=url, host=url != e.meet_url, video=e.video, warning=warning)
