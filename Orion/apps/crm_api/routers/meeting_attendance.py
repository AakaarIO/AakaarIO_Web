"""Meeting attendance through ORION's Join button.

    POST /api/v1/meetings/{id}/join               join: recorded, returns the link to open
    POST /api/v1/meetings/{id}/heartbeat          "still here" (every 30 s while in it)
    POST /api/v1/meetings/{id}/leave              left
    POST /api/v1/meetings/{id}/link/join?t=       the same three from a meeting email's
    POST /api/v1/meetings/{id}/link/heartbeat?t=  personal Join link (no sign-in: the
    POST /api/v1/meetings/{id}/link/leave?t=      link is signed for that person)
    GET  /api/v1/meetings/me/active               the meeting you're in now, if any
    GET  /api/v1/meetings/attendance              meetings with live counts      Manager+
    GET  /api/v1/meetings/attendance/people       per person: invited, joined, missed
    GET  /api/v1/meetings/{id}/attendance         one meeting: everyone's status and times

Statuses: Invited (not joined yet, meeting not over), Joined (in it now),
Left (joined, then left), Not joined (never joined, meeting over).

Managers, Admins and Owners see attendance. Admins and Owners see everyone;
a Manager sees the people they manage and meetings they organised or were in.
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.calendar_event import CalendarEvent
from apps.crm_api.models.meeting_attendance import MeetingAttendance, MeetingAttendanceLog
from apps.crm_api.services import meeting_links
from apps.crm_api.services.work import reach_of
from shared.auth_rbac import levels
from shared.auth_rbac.dependencies import get_current_principal
from shared.auth_rbac.service import Principal
from shared.db.models.user import User
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/meetings", tags=["meetings"])
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
Me = Annotated[Principal, Depends(get_current_principal)]
ManagerUp = Annotated[Principal, Depends(levels.require_level(levels.MANAGER))]

EARLY = timedelta(minutes=15)  # the Join button works from 15 minutes before
# A meeting that runs over is still being attended: joins and time keep counting
# up to this long after its planned end, so the real leaving time is recorded.
OVERRUN = timedelta(hours=4)
SILENCE = timedelta(seconds=90)  # no heartbeat for this long: they've left
STEP = 60  # at most this many seconds counted per heartbeat


def _now() -> datetime:
    return datetime.now(UTC)


def _iso(at: datetime | None) -> str | None:
    return at.isoformat() if at else None


# ── recording ─────────────────────────────────────────────────────────────
async def _event(db: AsyncSession, p: Principal, event_id: uuid.UUID) -> CalendarEvent:
    e = await db.get(CalendarEvent, event_id)
    if e is None or e.workspace_id != p.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Meeting not found")
    return e


async def _invited_ids(db: AsyncSession, ws: uuid.UUID, e: CalendarEvent) -> set[uuid.UUID]:
    """ORION people on the invite list, plus the organiser."""
    emails = {str(i).lower() for i in (e.invitees or [])}
    out: set[uuid.UUID] = {e.created_by} if e.created_by else set()
    if emails:
        rows = await db.execute(
            select(User.id).where(User.workspace_id == ws, func.lower(User.email).in_(emails))
        )
        out |= set(rows.scalars())
    return out


async def _may_join(db: AsyncSession, p: Principal, e: CalendarEvent) -> bool:
    """Invitees and the organiser may join; so may any Owner or Admin, invited
    or not — they can drop into any meeting in the workspace without asking."""
    return p.level >= levels.ADMIN or p.user_id in await _invited_ids(db, p.workspace_id, e)


def _log(row: MeetingAttendance, kind: str, at: datetime) -> MeetingAttendanceLog:
    return MeetingAttendanceLog(
        workspace_id=row.workspace_id,
        created_by=row.user_id,
        event_id=row.event_id,
        attendance_id=row.id,
        user_id=row.user_id,
        kind=kind,
        at=at,
    )


def _close(db: AsyncSession, row: MeetingAttendance, at: datetime, kind: str) -> None:
    if row.left_at is not None:
        return
    gap = (at - row.last_seen_at).total_seconds()
    row.seconds += int(max(0, min(gap, STEP)))
    row.left_at = at
    db.add(_log(row, kind, at))


def _cutoff(row: MeetingAttendance) -> datetime:
    """Past this, nobody is still in it: the planned end plus the overrun allowance."""
    return row.end_at + OVERRUN


def _settle(db: AsyncSession, rows: list[MeetingAttendance], now: datetime) -> None:
    """Anyone silent for 90 seconds has left (when last seen); a meeting running
    over keeps counting until its cutoff."""
    for row in rows:
        if row.left_at is None and now - row.last_seen_at > SILENCE:
            _close(db, row, min(row.last_seen_at, _cutoff(row)), "timeout")
        elif row.left_at is None and now >= _cutoff(row):
            _close(db, row, _cutoff(row), "leave")


async def record_join(db: AsyncSession, p: Principal, e: CalendarEvent) -> MeetingAttendance:
    """Count `p` as joining `e` now. Raises if they may not join or it isn't time."""
    now = _now()
    if now < e.start_at - EARLY:
        raise HTTPException(status.HTTP_409_CONFLICT, "This meeting hasn't started yet")
    if now >= e.end_at + OVERRUN:
        raise HTTPException(status.HTTP_409_CONFLICT, "This meeting has already ended")
    if not await _may_join(db, p, e):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You aren't invited to this meeting")
    row = (
        await db.execute(
            select(MeetingAttendance)
            .where(MeetingAttendance.event_id == e.id, MeetingAttendance.user_id == p.user_id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if row is None:
        row = MeetingAttendance(
            workspace_id=p.workspace_id,
            created_by=p.user_id,
            event_id=e.id,
            user_id=p.user_id,
            title=e.title,
            start_at=e.start_at,
            end_at=e.end_at,
            first_joined_at=now,
            last_seen_at=now,
            join_count=1,
            seconds=0,
        )
        db.add(row)
        await db.flush()
        db.add(_log(row, "join", now))
    else:
        _settle(db, [row], now)
        row.title, row.start_at, row.end_at = e.title, e.start_at, e.end_at
        if row.left_at is not None:  # back again
            row.left_at = None
            row.join_count += 1
            db.add(_log(row, "join", now))
        row.last_seen_at = now
    await db.flush()
    return row


async def count_join(db: AsyncSession, p: Principal, e: CalendarEvent) -> bool:
    """Record a join if it's meeting time and they may join; never refuse.

    For Join buttons that also do other things (Sync-up's Start opens the link
    even early, for the organiser to set up)."""
    now = _now()
    if not (e.start_at - EARLY <= now < e.end_at + OVERRUN):
        return False
    if not await _may_join(db, p, e):
        return False
    await record_join(db, p, e)
    return True


async def _mine(db: AsyncSession, p: Principal, event_id: uuid.UUID) -> MeetingAttendance:
    row = (
        await db.execute(
            select(MeetingAttendance)
            .where(
                MeetingAttendance.workspace_id == p.workspace_id,
                MeetingAttendance.event_id == event_id,
                MeetingAttendance.user_id == p.user_id,
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "You haven't joined this meeting")
    return row


def _presence(row: MeetingAttendance) -> dict[str, Any]:
    return {
        "event_id": str(row.event_id) if row.event_id else None,
        "title": row.title,
        "start_at": row.start_at.isoformat(),
        "end_at": row.end_at.isoformat(),
        "in_meeting": row.left_at is None,
        "joined_at": row.first_joined_at.isoformat(),
        "seconds": row.seconds,
    }


@router.post("/{event_id}/join")
async def join(event_id: uuid.UUID, db: Db, p: Me) -> dict[str, Any]:
    e = await _event(db, p, event_id)
    row = await record_join(db, p, e)
    return {**_presence(row), "url": e.meet_url}


@router.post("/{event_id}/heartbeat")
async def heartbeat(event_id: uuid.UUID, db: Db, p: Me) -> dict[str, Any]:
    return await _beat(db, p, event_id)


async def _beat(db: AsyncSession, p: Principal, event_id: uuid.UUID) -> dict[str, Any]:
    row = await _mine(db, p, event_id)
    now = _now()
    if now >= _cutoff(row):
        _close(db, row, _cutoff(row), "leave")
    elif row.left_at is None and now - row.last_seen_at > SILENCE:
        # The tab slept or lost its connection: they left then, and are back now.
        _close(db, row, row.last_seen_at, "timeout")
        row.left_at, row.last_seen_at = None, now
        row.join_count += 1
        db.add(_log(row, "join", now))
    elif row.left_at is None:
        row.seconds += int(max(0, min((now - row.last_seen_at).total_seconds(), STEP)))
        row.last_seen_at = now
    await db.flush()
    return _presence(row)


@router.post("/{event_id}/leave")
async def leave(event_id: uuid.UUID, db: Db, p: Me) -> dict[str, Any]:
    return await _leave(db, p, event_id)


async def _leave(db: AsyncSession, p: Principal, event_id: uuid.UUID) -> dict[str, Any]:
    row = await _mine(db, p, event_id)
    now = _now()
    _settle(db, [row], now)
    _close(db, row, min(now, _cutoff(row)), "leave")
    await db.flush()
    return _presence(row)


# ── the personal Join link in meeting emails ──────────────────────────────
async def _link_principal(db: AsyncSession, event_id: uuid.UUID, token: str) -> Principal:
    try:
        user_id, workspace_id = meeting_links.read_token(token, event_id)
    except meeting_links.BadMeetingLink as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, str(exc)) from exc
    person = await db.get(User, user_id)
    if person is None or person.workspace_id != workspace_id or not person.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "This join link is no longer valid")
    return Principal(
        user_id=person.id,
        workspace_id=person.workspace_id,
        email=person.email,
        permissions=frozenset(),
        level=person.level,
    )


Token = Annotated[str, Query(alias="t", min_length=20, max_length=2000)]


@router.post("/{event_id}/link/join")
async def link_join(event_id: uuid.UUID, db: Db, token: Token) -> dict[str, Any]:
    """Joining from the email: counted when it's meeting time; the call opens either way."""
    p = await _link_principal(db, event_id, token)
    e = await _event(db, p, event_id)
    base = {
        "url": e.meet_url,
        "title": e.title,
        "start_at": _iso(e.start_at),
        "end_at": _iso(e.end_at),
    }
    try:
        row = await record_join(db, p, e)
    except HTTPException as exc:
        # too early, long over, or no longer invited: say why, still give the link
        return {**base, "counted": False, "reason": exc.detail, "in_meeting": False}
    return {**_presence(row), **base, "counted": True}


@router.post("/{event_id}/link/heartbeat")
async def link_heartbeat(event_id: uuid.UUID, db: Db, token: Token) -> dict[str, Any]:
    return await _beat(db, await _link_principal(db, event_id, token), event_id)


@router.post("/{event_id}/link/leave")
async def link_leave(event_id: uuid.UUID, db: Db, token: Token) -> dict[str, Any]:
    return await _leave(db, await _link_principal(db, event_id, token), event_id)


@router.get("/me/active")
async def my_active(db: Db, p: Me) -> dict[str, Any]:
    now = _now()
    rows = list(
        (
            await db.execute(
                select(MeetingAttendance).where(
                    MeetingAttendance.workspace_id == p.workspace_id,
                    MeetingAttendance.user_id == p.user_id,
                    MeetingAttendance.left_at.is_(None),
                )
            )
        ).scalars()
    )
    # Past the planned end still counts: _settle closes only the silent, or at the cutoff.
    _settle(db, rows, now)
    await db.flush()
    live = [r for r in rows if r.left_at is None]
    return {"active": _presence(live[0]) if live else None, "next": None if live else await _starting(db, p, now)}


SOON = timedelta(minutes=5)  # "starting now" is said from five minutes before


async def _starting(db: AsyncSession, p: Principal, now: datetime) -> dict[str, Any] | None:
    """A meeting this person is invited to that is starting or under way, which
    they haven't been in yet: so ORION can offer to take them straight in.
    Only for the people invited (and the organiser), never for anyone else."""
    events = (
        await db.execute(
            select(CalendarEvent)
            .where(
                CalendarEvent.workspace_id == p.workspace_id,
                CalendarEvent.meet_url.is_not(None),
                CalendarEvent.all_day.is_(False),
                CalendarEvent.start_at <= now + SOON,
                CalendarEvent.end_at > now,
            )
            .order_by(CalendarEvent.start_at)
            .limit(40)
        )
    ).scalars().all()  # fmt: skip
    if not events:
        return None
    been = set(
        (
            await db.execute(
                select(MeetingAttendance.event_id).where(
                    MeetingAttendance.workspace_id == p.workspace_id,
                    MeetingAttendance.user_id == p.user_id,
                    MeetingAttendance.event_id.in_([e.id for e in events]),
                )
            )
        ).scalars()
    )
    for e in events:
        if e.id in been or not e.meet_url:
            continue
        if p.user_id in await _invited_ids(db, p.workspace_id, e):
            return {
                "event_id": str(e.id), "title": e.title, "start_at": e.start_at.isoformat(),
                "end_at": e.end_at.isoformat(), "live": e.start_at <= now,
            }  # fmt: skip
    return None


# ── who may see what ──────────────────────────────────────────────────────
async def _scope(db: AsyncSession, p: Principal) -> set[uuid.UUID] | None:
    """People whose attendance this person may see. None: everyone."""
    if p.level >= levels.ADMIN:
        return None
    reach = await reach_of(db, p)
    if reach.manages is None:
        return None
    direct = await db.execute(
        select(User.id).where(User.workspace_id == p.workspace_id, User.manager_id == p.user_id)
    )
    return set(reach.manages) | set(direct.scalars()) | {p.user_id}


async def _people(db: AsyncSession, ws: uuid.UUID) -> tuple[dict[str, uuid.UUID], dict[Any, str]]:
    rows = (
        await db.execute(select(User.id, User.email, User.full_name).where(User.workspace_id == ws))
    ).all()
    return {r.email.lower(): r.id for r in rows}, {r.id: r.full_name or r.email for r in rows}


def _invited(e: CalendarEvent, by_email: dict[str, uuid.UUID]) -> set[uuid.UUID]:
    out = {by_email[x] for x in (str(i).lower() for i in (e.invitees or [])) if x in by_email}
    if e.created_by:
        out.add(e.created_by)
    return out


def _status(row: MeetingAttendance | None, ended: bool) -> str:
    if row is None:
        return "not_joined" if ended else "invited"
    return "joined" if row.left_at is None else "left"


def _counts(invited: set[Any], rows: dict[Any, MeetingAttendance], ended: bool) -> dict[str, int]:
    everyone = invited | set(rows)
    st = [_status(rows.get(u), ended) for u in everyone]
    return {
        "invited": len(invited),
        "joined": len(rows),
        "active": st.count("joined"),
        "left": st.count("left"),
        "not_joined": st.count("not_joined"),
        "waiting": st.count("invited"),
    }


async def _rows_for(
    db: AsyncSession, ws: uuid.UUID, events: list[CalendarEvent]
) -> dict[uuid.UUID, dict[uuid.UUID, MeetingAttendance]]:
    if not events:
        return {}
    by_id = {e.id: e for e in events}
    event_ids = list(by_id)
    rows = list(
        (
            await db.execute(
                select(MeetingAttendance).where(
                    MeetingAttendance.workspace_id == ws,
                    MeetingAttendance.event_id.in_(event_ids),
                )
            )
        ).scalars()
    )
    for r in rows:  # a rescheduled or renamed meeting: keep the copy in step
        if r.event_id in by_id:
            e = by_id[r.event_id]
            r.title, r.start_at, r.end_at = e.title, e.start_at, e.end_at
    _settle(db, rows, _now())
    await db.flush()
    out: dict[uuid.UUID, dict[uuid.UUID, MeetingAttendance]] = defaultdict(dict)
    for r in rows:
        if r.event_id:
            out[r.event_id][r.user_id] = r
    return out


def _visible(
    p: Principal, scope: set[uuid.UUID] | None, e: CalendarEvent, invited: set[uuid.UUID]
) -> bool:
    if scope is None:
        return True
    return e.created_by == p.user_id or p.user_id in invited or bool(invited & scope)


def _shown(
    p: Principal, scope: set[uuid.UUID] | None, e: CalendarEvent, invited: set[uuid.UUID]
) -> set[uuid.UUID] | None:
    """Whose rows to list: everyone in meetings you organised or were in."""
    if scope is None or e.created_by == p.user_id or p.user_id in invited:
        return None
    return scope


# ── reading ───────────────────────────────────────────────────────────────
@router.get("/attendance")
async def meetings_attendance(
    db: Db, p: ManagerUp, days: Annotated[int, Query(ge=1, le=180)] = 30
) -> dict[str, Any]:
    now = _now()
    events = list(
        (
            await db.execute(
                select(CalendarEvent)
                .where(
                    CalendarEvent.workspace_id == p.workspace_id,
                    CalendarEvent.start_at >= now - timedelta(days=days),
                    CalendarEvent.start_at <= now + timedelta(days=1),
                    or_(
                        CalendarEvent.room_id.is_not(None),
                        func.jsonb_array_length(CalendarEvent.invitees) > 0,
                    ),
                )
                .order_by(CalendarEvent.start_at.desc())
                .limit(300)
            )
        ).scalars()
    )
    by_email, names = await _people(db, p.workspace_id)
    scope = await _scope(db, p)
    rows = await _rows_for(db, p.workspace_id, events)
    out = []
    for e in events:
        invited = _invited(e, by_email)
        if not _visible(p, scope, e, invited):
            continue
        ended = now >= e.end_at
        here = rows.get(e.id, {})
        # running over: still live while anyone is in it
        live = e.start_at <= now < e.end_at or any(r.left_at is None for r in here.values())
        out.append(
            {
                "id": str(e.id),
                "title": e.title,
                "start_at": e.start_at.isoformat(),
                "end_at": e.end_at.isoformat(),
                "state": "live" if live else ("ended" if ended else "upcoming"),
                "organiser": names.get(e.created_by, "") if e.created_by else "",
                "sync_up": e.room_id is not None,
                "counts": _counts(invited, here, ended),
            }
        )
    out.sort(key=lambda m: (m["state"] != "live", m["state"] != "upcoming"))
    return {"meetings": out, "as_of": now.isoformat()}


@router.get("/attendance/people")
async def people_attendance(
    db: Db, p: ManagerUp, days: Annotated[int, Query(ge=1, le=180)] = 30
) -> dict[str, Any]:
    """Per person, over meetings that have ended: invited, joined, missed, time."""
    now = _now()
    events = list(
        (
            await db.execute(
                select(CalendarEvent).where(
                    CalendarEvent.workspace_id == p.workspace_id,
                    CalendarEvent.start_at >= now - timedelta(days=days),
                    CalendarEvent.end_at <= now,
                )
            )
        ).scalars()
    )
    by_email, names = await _people(db, p.workspace_id)
    scope = await _scope(db, p)
    rows = await _rows_for(db, p.workspace_id, events)
    tally: dict[uuid.UUID, dict[str, int]] = defaultdict(
        lambda: {"invited": 0, "joined": 0, "missed": 0, "seconds": 0}
    )
    for e in events:
        attended = rows.get(e.id, {})
        for uid in _invited(e, by_email) | set(attended):
            t = tally[uid]
            t["invited"] += 1
            if uid in attended:
                t["joined"] += 1
                t["seconds"] += attended[uid].seconds
            else:
                t["missed"] += 1
    active = (
        await db.execute(
            select(User.id).where(User.workspace_id == p.workspace_id, User.is_active.is_(True))
        )
    ).scalars()
    people = []
    for uid in set(active) | set(tally):
        if scope is not None and uid not in scope:
            continue
        t = tally.get(uid, {"invited": 0, "joined": 0, "missed": 0, "seconds": 0})
        people.append(
            {
                "user_id": str(uid),
                "name": names.get(uid, "Former member"),
                **t,
                "minutes": round(t["seconds"] / 60),
                "rate": round(100 * t["joined"] / t["invited"]) if t["invited"] else None,
            }
        )
    people.sort(key=lambda r: (-int(r["invited"] or 0), str(r["name"])))
    return {"days": days, "people": people}


@router.get("/{event_id}/attendance")
async def meeting_attendance(event_id: uuid.UUID, db: Db, p: ManagerUp) -> dict[str, Any]:
    e = await _event(db, p, event_id)
    now = _now()
    by_email, names = await _people(db, p.workspace_id)
    invited = _invited(e, by_email)
    scope = await _scope(db, p)
    if not _visible(p, scope, e, invited):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Meeting not found")
    shown = _shown(p, scope, e, invited)
    attended = (await _rows_for(db, p.workspace_id, [e])).get(e.id, {})
    ended = now >= e.end_at
    logs = list(
        (
            await db.execute(
                select(MeetingAttendanceLog)
                .where(
                    MeetingAttendanceLog.workspace_id == p.workspace_id,
                    MeetingAttendanceLog.event_id == e.id,
                )
                .order_by(MeetingAttendanceLog.at)
            )
        ).scalars()
    )
    everyone = invited | set(attended)
    if shown is not None:
        everyone &= shown
    order = {"joined": 0, "left": 1, "invited": 2, "not_joined": 3}
    participants = sorted(
        (
            {
                "user_id": str(uid),
                "name": names.get(uid, "Former member"),
                "invited": uid in invited,
                "organiser": uid == e.created_by,
                "status": _status(attended.get(uid), ended),
                "first_joined_at": attended[uid].first_joined_at.isoformat()
                if uid in attended
                else None,
                "left_at": _iso(attended[uid].left_at) if uid in attended else None,
                "joins": attended[uid].join_count if uid in attended else 0,
                "minutes": round(attended[uid].seconds / 60) if uid in attended else 0,
            }
            for uid in everyone
        ),
        key=lambda r: (order[str(r["status"])], str(r["name"])),
    )
    return {
        "id": str(e.id),
        "title": e.title,
        "start_at": e.start_at.isoformat(),
        "end_at": e.end_at.isoformat(),
        "state": (
            "live"
            if any(r.left_at is None for r in attended.values()) and e.start_at <= now
            else "ended"
            if ended
            else ("live" if e.start_at <= now else "upcoming")
        ),
        "counts": _counts(
            invited if shown is None else invited & shown,
            {u: r for u, r in attended.items() if shown is None or u in shown},
            ended,
        ),
        "participants": participants,
        "history": [
            {
                "name": names.get(x.user_id, "Former member"),
                "kind": x.kind,
                "at": x.at.isoformat(),
            }
            for x in logs
            if shown is None or x.user_id in shown
        ],
        "as_of": now.isoformat(),
    }


__all__ = ["count_join", "record_join", "router"]
