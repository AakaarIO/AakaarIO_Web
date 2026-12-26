"""Leave, attendance and notifications.

Leave
    GET    /api/v1/leave                 your requests
    GET    /api/v1/leave/team            requests from people you manage (to approve)
    GET    /api/v1/leave/approvers       who you can send a request to
    GET    /api/v1/leave/now             who is away today and next, and how many requests wait
    POST   /api/v1/leave                 ask for leave
    POST   /api/v1/leave/{id}/approve    approve (whoever manages the person; any Admin or Owner)
    POST   /api/v1/leave/{id}/reject     reject, with a note
    POST   /api/v1/leave/{id}/cancel     withdraw (the person, before it starts; or an approver)
Attendance
    GET    /api/v1/attendance/today      your punch in/out today, and your leave if it bears on it
    GET    /api/v1/attendance            your last days
    GET    /api/v1/attendance/team       a day's attendance for people you manage
    POST   /api/v1/attendance/punch-in   with the browser's location, if shared; from_leave: back
                                         early, which ends the leave the day before
    POST   /api/v1/attendance/punch-out
Notifications
    GET    /api/v1/notifications              your inbox (+ unread count)
    POST   /api/v1/notifications/read         mark some or all read
    GET    /api/v1/notifications/preferences  which emails you get (PUT to change)
    GET    /api/v1/notifications/log          delivery log (Admins)
    POST   /api/v1/notifications/log/retry    send failed emails again (Admins)

Every change notifies the person and whoever manages them (services/notify.py).
Leave is also shown to every Admin and Owner: asked, decided, cancelled, and
when the person punches in again.
"""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import false, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.people_ops import (
    CATEGORIES,
    LEAVE_KINDS,
    AttendanceRecord,
    LeaveRequest,
    Notification,
    NotificationPreference,
)
from apps.crm_api.models.team import TeamMember
from apps.crm_api.services import notify as nt
from apps.crm_api.services.work import Reach, current_zone, reach_of, today
from shared.audit.service import AuditService
from shared.auth_rbac import levels
from shared.auth_rbac.dependencies import get_current_principal
from shared.auth_rbac.service import Principal
from shared.db.models.user import User
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1", tags=["people"])
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
Me = Annotated[Principal, Depends(get_current_principal)]
AdminUp = Annotated[Principal, Depends(levels.require_level(levels.ADMIN))]

KIND_LABEL = {
    "casual": "Casual leave",
    "sick": "Sick leave",
    "earned": "Earned leave",
    "unpaid": "Unpaid leave",
    "other": "Leave",
}


async def _names(db: AsyncSession, ws: uuid.UUID, ids: set[Any]) -> dict[Any, str]:
    ids = {i for i in ids if i}
    if not ids:
        return {}
    rows = await db.execute(
        select(User.id, User.full_name, User.email).where(User.workspace_id == ws, User.id.in_(ids))
    )
    return {r.id: r.full_name or r.email for r in rows}


def _day(d: date) -> str:
    return f"{d:%a, %d %b %Y}"


def _clock(at: datetime) -> str:
    return f"{at.astimezone(current_zone()):%d %b %Y, %I:%M %p %Z}"


def _time(at: datetime) -> str:
    return f"{at.astimezone(current_zone()):%I:%M %p}"


# ── leave ─────────────────────────────────────────────────────────────────
class LeaveIn(BaseModel):
    kind: str = Field(pattern=f"^({'|'.join(LEAVE_KINDS)})$")
    starts_on: date
    ends_on: date
    half_day: bool = False
    reason: str | None = Field(default=None, max_length=1000)
    #: Who they are sending it to (GET /leave/approvers). None: everyone who can decide.
    approver_id: uuid.UUID | None = None

    @model_validator(mode="after")
    def _dates(self) -> LeaveIn:
        if self.ends_on < self.starts_on:
            raise ValueError("The last day can't be before the first")
        if (self.ends_on - self.starts_on).days >= 90:
            raise ValueError("Ask for at most 90 days at a time")
        if self.starts_on < today() - timedelta(days=30):
            raise ValueError("Leave can be recorded up to 30 days back")
        if self.half_day and self.ends_on != self.starts_on:
            raise ValueError("A half day is a single day")
        self.reason = (self.reason or "").strip() or None
        return self


class DecisionIn(BaseModel):
    note: str | None = Field(default=None, max_length=1000)


def _days(r: LeaveRequest) -> float:
    return 0.5 if r.half_day else float((r.ends_on - r.starts_on).days + 1)


def _when_text(r: LeaveRequest) -> str:
    if r.starts_on == r.ends_on:
        return _day(r.starts_on) + (" (half day)" if r.half_day else "")
    return f"{_day(r.starts_on)} to {_day(r.ends_on)}"


async def _managed(db: AsyncSession, p: Principal, reach: Reach) -> set[uuid.UUID] | None:
    """Whose leave and attendance you look after. None: everyone (Admins).

    The people ORION already says you manage, plus anyone who reports to you
    directly and the members of teams you lead: the same people who are told
    when they ask for leave (services/notify.managers_of).
    """
    if reach.manages is None:
        return None
    direct = await db.execute(
        select(User.id).where(User.workspace_id == p.workspace_id, User.manager_id == p.user_id)
    )
    led = select(TeamMember.team_id).where(
        TeamMember.workspace_id == p.workspace_id,
        TeamMember.user_id == p.user_id,
        TeamMember.role == "lead",
    )
    members = await db.execute(
        select(TeamMember.user_id).where(
            TeamMember.workspace_id == p.workspace_id, TeamMember.team_id.in_(led)
        )
    )
    return (set(reach.manages) | set(direct.scalars()) | set(members.scalars())) - {p.user_id}


def _looks_after(managed: set[uuid.UUID] | None, user_id: uuid.UUID) -> bool:
    return managed is None or user_id in managed


def _may_decide(reach: Reach, managed: set[uuid.UUID] | None, r: LeaveRequest) -> bool:
    if r.user_id == reach.me:
        return reach.level >= levels.OWNER  # nobody approves their own leave but the Owner
    return _looks_after(managed, r.user_id)


def _leave_out(
    r: LeaveRequest,
    names: dict[Any, str],
    reach: Reach | None = None,
    managed: set[uuid.UUID] | None = frozenset(),  # type: ignore[assignment]
) -> dict[str, Any]:
    return {
        "id": str(r.id),
        "user_id": str(r.user_id),
        "person": names.get(r.user_id, ""),
        "kind": r.kind,
        "kind_label": KIND_LABEL[r.kind],
        "starts_on": r.starts_on.isoformat(),
        "ends_on": r.ends_on.isoformat(),
        "half_day": r.half_day,
        "days": _days(r),
        "reason": r.reason,
        "status": r.status,
        "decided_by": names.get(r.decided_by, "") if r.decided_by else "",
        "approver_id": str(r.approver_id) if r.approver_id else None,
        "approver": names.get(r.approver_id, "") if r.approver_id else "",
        "decided_at": r.decided_at.isoformat() if r.decided_at else None,
        "decision_note": r.decision_note,
        "created_at": r.created_at.isoformat() if r.created_at else None,
        "can_decide": bool(reach and r.status == "pending" and _may_decide(reach, managed, r)),
    }


async def _approvers(db: AsyncSession, ws: uuid.UUID, user_id: uuid.UUID) -> set[uuid.UUID]:
    """Everyone who can decide this person's leave and should see it: whoever
    manages them, and every Admin and Owner (any of them may approve it)."""
    found = await nt.managers_of(db, ws, user_id)
    rows = await db.execute(
        select(User.id).where(
            User.workspace_id == ws,
            User.is_active.is_(True),
            User.level >= levels.ADMIN,
            User.id != user_id,
        )
    )
    return found | set(rows.scalars())


def _leave_facts(r: LeaveRequest, person: str) -> list[tuple[str, str]]:
    facts = [
        ("Person", person),
        ("Type", KIND_LABEL[r.kind]),
        ("When", _when_text(r)),
        ("Days", f"{_days(r):g}"),
    ]
    if r.reason:
        facts.append(("Reason", r.reason[:300]))
    return facts


@router.get("/leave")
async def my_leave(db: Db, p: Me) -> dict[str, Any]:
    rows = (
        (
            await db.execute(
                select(LeaveRequest)
                .where(
                    LeaveRequest.workspace_id == p.workspace_id,
                    LeaveRequest.user_id == p.user_id,
                )
                .order_by(LeaveRequest.starts_on.desc())
                .limit(100)
            )
        )
        .scalars()
        .all()
    )
    names = await _names(
        db, p.workspace_id, {p.user_id} | {x for r in rows for x in (r.decided_by, r.approver_id)}
    )
    year = today().replace(month=1, day=1)
    taken: dict[str, float] = {}
    for r in rows:
        if r.status == "approved" and r.starts_on >= year:
            taken[r.kind] = taken.get(r.kind, 0) + _days(r)
    return {"requests": [_leave_out(r, names) for r in rows], "taken_this_year": taken}


@router.get("/leave/team")
async def team_leave(
    db: Db,
    p: Me,
    state: Annotated[str | None, Query(pattern="^(pending|approved|rejected|cancelled)$")] = None,
) -> dict[str, Any]:
    reach = await reach_of(db, p)
    managed = await _managed(db, p, reach)
    if managed is not None and not managed:
        return {"requests": [], "manages": False}
    q = select(LeaveRequest).where(LeaveRequest.workspace_id == p.workspace_id)
    if managed is not None:
        q = q.where(LeaveRequest.user_id.in_(managed))
    elif p.level < levels.OWNER:
        q = q.where(LeaveRequest.user_id != p.user_id)
    if state:
        q = q.where(LeaveRequest.status == state)
    q = q.order_by(LeaveRequest.status != "pending", LeaveRequest.starts_on.desc()).limit(200)
    rows = (await db.execute(q)).scalars().all()
    names = await _names(
        db,
        p.workspace_id,
        {x for r in rows for x in (r.user_id, r.decided_by, r.approver_id)},
    )
    return {"requests": [_leave_out(r, names, reach, managed) for r in rows], "manages": True}


@router.get("/leave/approvers")
async def leave_approvers(db: Db, p: Me) -> dict[str, Any]:
    """Who this person can send a leave request to: whoever manages them, and
    every Admin and Owner."""
    mine = await nt.managers_of(db, p.workspace_id, p.user_id)
    ids = await _approvers(db, p.workspace_id, p.user_id)
    rows = (
        (
            await db.execute(
                select(User)
                .where(User.workspace_id == p.workspace_id, User.id.in_(ids) if ids else false())
                .order_by(User.level.desc(), User.full_name)
            )
        )
        .scalars()
        .all()
    )
    return {
        "approvers": [
            {
                "id": str(u.id),
                "name": u.full_name or u.email,
                "level_name": levels.LEVEL_NAMES.get(u.level, ""),
                "manages_you": u.id in mine,
            }
            for u in rows
        ]
    }


@router.get("/leave/now")
async def leave_now(db: Db, p: Me) -> dict[str, Any]:
    """Who is away today, who goes next, and how many requests wait: for the
    people this caller looks after (Admins and Owners: everyone)."""
    reach = await reach_of(db, p)
    managed = await _managed(db, p, reach)
    if managed is not None and not managed:
        return {"manages": False, "today": [], "upcoming": [], "pending": 0}
    d = today()
    scope = [LeaveRequest.workspace_id == p.workspace_id]
    if managed is not None:
        scope.append(LeaveRequest.user_id.in_(managed))
    rows = (
        (
            await db.execute(
                select(LeaveRequest)
                .where(
                    *scope,
                    LeaveRequest.status == "approved",
                    LeaveRequest.ends_on >= d,
                    LeaveRequest.starts_on <= d + timedelta(days=14),
                )
                .order_by(LeaveRequest.starts_on)
                .limit(100)
            )
        )
        .scalars()
        .all()
    )
    waiting = (
        await db.execute(
            select(func.count())
            .select_from(LeaveRequest)
            .where(*scope, LeaveRequest.status == "pending", LeaveRequest.user_id != p.user_id)
        )
    ).scalar_one()
    names = await _names(db, p.workspace_id, {r.user_id for r in rows})

    def row(r: LeaveRequest) -> dict[str, Any]:
        return {
            "id": str(r.id),
            "user_id": str(r.user_id),
            "person": names.get(r.user_id, ""),
            "kind_label": KIND_LABEL[r.kind],
            "starts_on": r.starts_on.isoformat(),
            "ends_on": r.ends_on.isoformat(),
            "half_day": r.half_day,
            "days": _days(r),
        }

    return {
        "manages": True,
        "today": [row(r) for r in rows if r.starts_on <= d],
        "upcoming": [row(r) for r in rows if r.starts_on > d],
        "pending": waiting,
    }


@router.post("/leave", status_code=status.HTTP_201_CREATED)
async def ask_leave(payload: LeaveIn, db: Db, p: Me, background: BackgroundTasks) -> dict[str, Any]:
    clash = (
        await db.execute(
            select(LeaveRequest.id).where(
                LeaveRequest.workspace_id == p.workspace_id,
                LeaveRequest.user_id == p.user_id,
                LeaveRequest.status.in_(("pending", "approved")),
                LeaveRequest.starts_on <= payload.ends_on,
                LeaveRequest.ends_on >= payload.starts_on,
            )
        )
    ).first()
    if clash:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "You already have leave asked for on those days"
        )
    everyone = await _approvers(db, p.workspace_id, p.user_id)
    if payload.approver_id is not None and payload.approver_id not in everyone:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Send it to someone who manages you, or to an Admin or Owner",
        )
    r = LeaveRequest(
        workspace_id=p.workspace_id,
        created_by=p.user_id,
        user_id=p.user_id,
        status="pending",
        **payload.model_dump(),
    )
    db.add(r)
    await db.flush()
    await db.refresh(r)
    names = await _names(db, p.workspace_id, {p.user_id, r.approver_id})
    me = names.get(p.user_id, "")
    facts = _leave_facts(r, me)
    sent_to = names.get(r.approver_id, "") if r.approver_id else ""
    if sent_to:
        facts.append(("Sent to", sent_to))
    await nt.notify(
        db,
        workspace_id=p.workspace_id,
        users=[p.user_id],
        category="leave",
        event="leave.submitted",
        title="Your leave request was sent" + (f" to {sent_to}" if sent_to else ""),
        body="You'll get an email as soon as it's approved or rejected.",
        facts=facts,
        link="/team?view=leave",
        entity_id=r.id,
    )
    await nt.notify(
        db,
        workspace_id=p.workspace_id,
        # Sent to one person: the request goes to them alone. The others still
        # see it waiting on their pages, and any of them may decide it.
        users=[r.approver_id] if r.approver_id else everyone,
        category="leave",
        event="leave.submitted",
        title=(
            f"{me} asked you to approve {KIND_LABEL[r.kind].lower()}"
            if r.approver_id
            else f"{me} asked for {KIND_LABEL[r.kind].lower()}"
        ),
        body="Approve or reject it in ORION under Leave, Team requests.",
        facts=facts,
        link="/team?view=leave&tab=team",
        entity_id=r.id,
        actor=p.user_id,
    )
    await AuditService(db, p.workspace_id).record(
        action="leave.requested",
        entity_type="leave_request",
        entity_id=r.id,
        actor_id=p.user_id,
        after={"kind": r.kind, "from": r.starts_on.isoformat(), "to": r.ends_on.isoformat()},
    )
    background.add_task(nt.deliver_soon)
    return _leave_out(r, names)


async def _leave(db: AsyncSession, p: Principal, leave_id: uuid.UUID) -> LeaveRequest:
    r = (
        await db.execute(
            select(LeaveRequest)
            .where(LeaveRequest.id == leave_id, LeaveRequest.workspace_id == p.workspace_id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if r is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Leave request not found")
    return r


async def _decide(
    leave_id: uuid.UUID, verdict: str, payload: DecisionIn, db: AsyncSession, p: Principal
) -> dict[str, Any]:
    r = await _leave(db, p, leave_id)
    reach = await reach_of(db, p)
    managed = await _managed(db, p, reach)
    if not _may_decide(reach, managed, r):
        if r.user_id != p.user_id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Leave request not found")
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Someone who manages you decides your leave")
    if r.status != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, f"This request is already {r.status}")
    r.status, r.decided_by, r.decided_at = verdict, p.user_id, datetime.now(UTC)
    r.decision_note = (payload.note or "").strip() or None
    await db.flush()
    names = await _names(db, p.workspace_id, {r.user_id, p.user_id, r.approver_id})
    person, by = names.get(r.user_id, ""), names.get(p.user_id, "")
    facts = [*_leave_facts(r, person), ("Decided by", by)]
    if r.decision_note:
        facts.append(("Note", r.decision_note[:300]))
    await nt.notify(
        db,
        workspace_id=p.workspace_id,
        users=[r.user_id],
        category="leave",
        event=f"leave.{verdict}",
        title=f"Your leave was {verdict}",
        body=f"{by} {verdict} your request for {_when_text(r)}.",
        facts=facts,
        link="/team?view=leave",
        entity_id=r.id,
        actor=p.user_id,
    )
    await nt.notify(
        db,
        workspace_id=p.workspace_id,
        users=await _approvers(db, p.workspace_id, r.user_id) - {p.user_id},
        category="team",
        event=f"leave.{verdict}",
        title=f"{person}'s leave was {verdict}",
        body=f"{by} {verdict} it.",
        facts=facts,
        link="/team?view=leave&tab=team",
        entity_id=r.id,
        actor=p.user_id,
    )
    await AuditService(db, p.workspace_id).record(
        action=f"leave.{verdict}",
        entity_type="leave_request",
        entity_id=r.id,
        actor_id=p.user_id,
    )
    return _leave_out(r, names, reach, managed)


@router.post("/leave/{leave_id}/approve")
async def approve_leave(
    leave_id: uuid.UUID,
    db: Db,
    p: Me,
    background: BackgroundTasks,
    payload: DecisionIn | None = None,
) -> dict[str, Any]:
    out = await _decide(leave_id, "approved", payload or DecisionIn(), db, p)
    background.add_task(nt.deliver_soon)
    return out


@router.post("/leave/{leave_id}/reject")
async def reject_leave(
    leave_id: uuid.UUID,
    db: Db,
    p: Me,
    background: BackgroundTasks,
    payload: DecisionIn | None = None,
) -> dict[str, Any]:
    out = await _decide(leave_id, "rejected", payload or DecisionIn(), db, p)
    background.add_task(nt.deliver_soon)
    return out


@router.post("/leave/{leave_id}/cancel")
async def cancel_leave(
    leave_id: uuid.UUID, db: Db, p: Me, background: BackgroundTasks
) -> dict[str, Any]:
    r = await _leave(db, p, leave_id)
    reach = await reach_of(db, p)
    managed = await _managed(db, p, reach)
    own = r.user_id == p.user_id
    if not own and not _looks_after(managed, r.user_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Leave request not found")
    if r.status not in ("pending", "approved"):
        raise HTTPException(status.HTTP_409_CONFLICT, f"This request is already {r.status}")
    if own and r.status == "approved" and r.starts_on <= today() and p.level < levels.OWNER:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "This leave has started. Ask whoever manages you to cancel it",
        )
    r.status = "cancelled"
    r.decided_by, r.decided_at = p.user_id, datetime.now(UTC)
    await db.flush()
    names = await _names(db, p.workspace_id, {r.user_id, p.user_id, r.approver_id})
    person, by = names.get(r.user_id, ""), names.get(p.user_id, "")
    facts = [*_leave_facts(r, person), ("Cancelled by", by)]
    await nt.notify(
        db,
        workspace_id=p.workspace_id,
        users=[r.user_id],
        category="leave",
        event="leave.cancelled",
        title="Your leave was cancelled",
        body=f"{by} cancelled the request for {_when_text(r)}.",
        facts=facts,
        link="/team?view=leave",
        entity_id=r.id,
        actor=p.user_id,
    )
    await nt.notify(
        db,
        workspace_id=p.workspace_id,
        users=await _approvers(db, p.workspace_id, r.user_id),
        category="leave",
        event="leave.cancelled",
        title=f"{person}'s leave was cancelled",
        body=f"{by} cancelled it.",
        facts=facts,
        link="/team?view=leave&tab=team",
        entity_id=r.id,
        actor=p.user_id,
    )
    await AuditService(db, p.workspace_id).record(
        action="leave.cancelled",
        entity_type="leave_request",
        entity_id=r.id,
        actor_id=p.user_id,
    )
    background.add_task(nt.deliver_soon)
    return _leave_out(r, names, reach, managed)


# ── attendance ────────────────────────────────────────────────────────────
class PunchIn(BaseModel):
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    accuracy: float | None = Field(default=None, ge=0, le=100_000)
    place: str | None = Field(default=None, max_length=200)
    #: "Punch in from leave": they are back, on a day their leave still covers.
    from_leave: bool = False

    @model_validator(mode="after")
    def _pair(self) -> PunchIn:
        if (self.lat is None) != (self.lng is None):
            raise ValueError("Send both latitude and longitude, or neither")
        self.place = " ".join((self.place or "").split()) or None
        return self


def _where(lat: float | None, lng: float | None, acc: float | None, place: str | None) -> str:
    if lat is None or lng is None:
        return place or "Not shared"
    spot = f"{lat:.5f}, {lng:.5f}" + (f" (±{acc:.0f} m)" if acc is not None else "")
    return f"{place} · {spot}" if place else spot


def _map(lat: float | None, lng: float | None) -> str | None:
    if lat is None or lng is None:
        return None
    return f"https://maps.google.com/?q={lat:.6f},{lng:.6f}"


def _att_out(a: AttendanceRecord, names: dict[Any, str] | None = None) -> dict[str, Any]:
    worked = ((a.out_at or datetime.now(UTC)) - a.in_at).total_seconds() / 3600
    return {
        "id": str(a.id),
        "user_id": str(a.user_id),
        "person": (names or {}).get(a.user_id, ""),
        "day": a.day.isoformat(),
        "in_at": a.in_at.isoformat(),
        "in_where": _where(a.in_lat, a.in_lng, a.in_accuracy, a.in_place),
        "in_map": _map(a.in_lat, a.in_lng),
        "out_at": a.out_at.isoformat() if a.out_at else None,
        "out_where": _where(a.out_lat, a.out_lng, a.out_accuracy, a.out_place)
        if a.out_at
        else None,
        "out_map": _map(a.out_lat, a.out_lng) if a.out_at else None,
        "hours": round(max(worked, 0), 2),
    }


async def _today_record(
    db: AsyncSession, p: Principal, lock: bool = False
) -> AttendanceRecord | None:
    q = select(AttendanceRecord).where(
        AttendanceRecord.workspace_id == p.workspace_id,
        AttendanceRecord.user_id == p.user_id,
        AttendanceRecord.day == today(),
    )
    if lock:
        q = q.with_for_update()
    return (await db.execute(q)).scalar_one_or_none()


async def _punch_notice(db: AsyncSession, p: Principal, a: AttendanceRecord, which: str) -> None:
    names = await _names(db, p.workspace_id, {p.user_id})
    person = names.get(p.user_id, "")
    if which == "in":
        at, lat, lng, acc, place = a.in_at, a.in_lat, a.in_lng, a.in_accuracy, a.in_place
    else:
        assert a.out_at is not None
        at, lat, lng, acc, place = a.out_at, a.out_lat, a.out_lng, a.out_accuracy, a.out_place
    facts = [
        ("Person", person),
        ("Date", _day(a.day)),
        ("Time", _clock(at)),
        ("Location", _where(lat, lng, acc, place)),
    ]
    if (where := _map(lat, lng)) is not None:
        facts.append(("Map", where))
    if which == "out":
        facts.append(("Worked", f"{(at - a.in_at).total_seconds() / 3600:.1f} hours"))
    word = "Punched in" if which == "in" else "Punched out"
    await nt.notify(
        db,
        workspace_id=p.workspace_id,
        users=[p.user_id],
        category="attendance",
        event=f"attendance.punch_{which}",
        title=f"{word} at {_time(at)}",
        body=f"Your attendance for {_day(a.day)} is recorded.",
        facts=facts,
        link="/team?view=attendance",
        entity_id=a.id,
        dedupe_key=f"attendance:{a.id}:{which}",
    )
    await nt.notify(
        db,
        workspace_id=p.workspace_id,
        users=await nt.managers_of(db, p.workspace_id, p.user_id),
        category="team",
        event=f"attendance.punch_{which}",
        title=f"{person} {word.lower()} at {_time(at)}",
        body=f"Attendance for {_day(a.day)}.",
        facts=facts,
        link="/team?view=attendance&tab=team",
        entity_id=a.id,
        actor=p.user_id,
        dedupe_key=f"attendance:{a.id}:{which}",
    )
    await AuditService(db, p.workspace_id).record(
        action=f"attendance.punch_{which}",
        entity_type="attendance",
        entity_id=a.id,
        actor_id=p.user_id,
    )


async def _my_leave_today(
    db: AsyncSession, p: Principal, lock: bool = False
) -> tuple[LeaveRequest | None, str | None]:
    """This person's leave as it bears on punching in today.

    ("on_leave", r): approved full-day leave covers today.
    ("returning", r): their last approved leave has ended and they have not
    punched in since: today is the day they come back.
    """
    d = today()
    q = (
        select(LeaveRequest)
        .where(
            LeaveRequest.workspace_id == p.workspace_id,
            LeaveRequest.user_id == p.user_id,
            LeaveRequest.status == "approved",
            LeaveRequest.half_day.is_(False),
            LeaveRequest.starts_on <= d,
            LeaveRequest.ends_on >= d - timedelta(days=14),
        )
        .order_by(LeaveRequest.ends_on.desc())
        .limit(1)
    )
    r = (await db.execute(q.with_for_update() if lock else q)).scalar_one_or_none()
    if r is None:
        return None, None
    if r.ends_on >= d:
        return r, "on_leave"
    since = await db.scalar(
        select(AttendanceRecord.id).where(
            AttendanceRecord.workspace_id == p.workspace_id,
            AttendanceRecord.user_id == p.user_id,
            AttendanceRecord.day > r.ends_on,
        )
    )
    return (None, None) if since else (r, "returning")


async def _back_from_leave(
    db: AsyncSession, p: Principal, r: LeaveRequest, *, early: bool
) -> None:
    """They punched in after leave. Back early: the leave stops the day before
    (or is cancelled, if it only began today), so the days they work are not
    counted as leave. Everyone who looks after them is told they are back."""
    d = today()
    planned = _when_text(r)
    if early:
        if r.starts_on >= d:
            r.status = "cancelled"
        else:
            r.ends_on = d - timedelta(days=1)
        note = f"Came back early on {_day(d)}"
        r.decision_note = f"{r.decision_note} · {note}" if r.decision_note else note
        await db.flush()
        await AuditService(db, p.workspace_id).record(
            action="leave.ended_early",
            entity_type="leave_request",
            entity_id=r.id,
            actor_id=p.user_id,
            after={"to": r.ends_on.isoformat(), "status": r.status},
        )
    names = await _names(db, p.workspace_id, {p.user_id})
    person = names.get(p.user_id, "")
    facts = [
        ("Person", person),
        ("Type", KIND_LABEL[r.kind]),
        ("Leave was", planned),
        ("Back on", _day(d)),
    ]
    await nt.notify(
        db,
        workspace_id=p.workspace_id,
        users=await _approvers(db, p.workspace_id, p.user_id),
        category="team",
        event="leave.returned",
        title=f"{person} is back from leave" + (" early" if early else ""),
        body="They punched in today.",
        facts=facts,
        link="/team?view=attendance&tab=team",
        entity_id=r.id,
        actor=p.user_id,
        dedupe_key=f"leave:{r.id}:returned",
    )


@router.get("/attendance/today")
async def attendance_today(db: Db, p: Me) -> dict[str, Any]:
    a = await _today_record(db, p)
    r, state = await _my_leave_today(db, p)
    leave = None
    if r is not None and (state == "on_leave" or a is None):
        leave = {
            "state": state,
            "id": str(r.id),
            "kind_label": KIND_LABEL[r.kind],
            "starts_on": r.starts_on.isoformat(),
            "ends_on": r.ends_on.isoformat(),
            "when": _when_text(r),
        }
    return {"day": today().isoformat(), "record": _att_out(a) if a else None, "leave": leave}


@router.get("/attendance")
async def my_attendance(
    db: Db, p: Me, days: Annotated[int, Query(ge=1, le=120)] = 30
) -> dict[str, Any]:
    rows = (
        (
            await db.execute(
                select(AttendanceRecord)
                .where(
                    AttendanceRecord.workspace_id == p.workspace_id,
                    AttendanceRecord.user_id == p.user_id,
                    AttendanceRecord.day > today() - timedelta(days=days),
                )
                .order_by(AttendanceRecord.day.desc())
            )
        )
        .scalars()
        .all()
    )
    return {"records": [_att_out(a) for a in rows]}


def _state(user_id: uuid.UUID, records: dict[Any, AttendanceRecord], on_leave: set[Any]) -> str:
    a = records.get(user_id)
    if a is None:
        return "on_leave" if user_id in on_leave else "absent"
    return "in" if a.out_at is None else "out"


@router.get("/attendance/team")
async def team_attendance(db: Db, p: Me, day: date | None = None) -> dict[str, Any]:
    d = day or today()
    managed = await _managed(db, p, await reach_of(db, p))
    if managed is not None and not managed:
        return {"day": d.isoformat(), "people": [], "manages": False}
    q = select(User).where(
        User.workspace_id == p.workspace_id, User.is_active.is_(True), User.id != p.user_id
    )
    if managed is not None:
        q = q.where(User.id.in_(managed))
    people = (await db.execute(q.order_by(User.full_name))).scalars().all()
    ids = [u.id for u in people]
    who = AttendanceRecord.user_id.in_(ids) if ids else false()
    records = {
        a.user_id: a
        for a in (
            await db.execute(
                select(AttendanceRecord).where(
                    AttendanceRecord.workspace_id == p.workspace_id,
                    AttendanceRecord.day == d,
                    who,
                )
            )
        ).scalars()
    }
    on_leave = set(
        (
            await db.execute(
                select(LeaveRequest.user_id).where(
                    LeaveRequest.workspace_id == p.workspace_id,
                    LeaveRequest.status == "approved",
                    LeaveRequest.starts_on <= d,
                    LeaveRequest.ends_on >= d,
                    LeaveRequest.user_id.in_(ids) if ids else false(),
                )
            )
        ).scalars()
    )
    return {
        "day": d.isoformat(),
        "manages": True,
        "people": [
            {
                "user_id": str(u.id),
                "name": u.full_name or u.email,
                "state": _state(u.id, records, on_leave),
                "record": _att_out(records[u.id]) if u.id in records else None,
            }
            for u in people
        ],
    }


@router.post("/attendance/punch-in", status_code=status.HTTP_201_CREATED)
async def punch_in(payload: PunchIn, db: Db, p: Me, background: BackgroundTasks) -> dict[str, Any]:
    already = HTTPException(status.HTTP_409_CONFLICT, "You've already punched in today")
    if await _today_record(db, p, lock=True) is not None:
        raise already
    leave, leave_state = await _my_leave_today(db, p, lock=True)
    if leave_state == "on_leave" and not payload.from_leave:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "You're on approved leave today. Use Punch in from leave if you're back early",
        )
    a = AttendanceRecord(
        workspace_id=p.workspace_id,
        created_by=p.user_id,
        user_id=p.user_id,
        day=today(),
        in_at=datetime.now(UTC),
        in_lat=payload.lat,
        in_lng=payload.lng,
        in_accuracy=payload.accuracy,
        in_place=payload.place,
    )
    try:
        async with db.begin_nested():  # two taps at once: the unique day lets one through
            db.add(a)
            await db.flush()
    except IntegrityError as exc:
        raise already from exc
    await _punch_notice(db, p, a, "in")
    if leave is not None:
        await _back_from_leave(db, p, leave, early=leave_state == "on_leave")
    background.add_task(nt.deliver_soon)
    return _att_out(a)


@router.post("/attendance/punch-out")
async def punch_out(payload: PunchIn, db: Db, p: Me, background: BackgroundTasks) -> dict[str, Any]:
    a = await _today_record(db, p, lock=True)
    if a is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Punch in first")
    if a.out_at is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "You've already punched out today")
    a.out_at = datetime.now(UTC)
    a.out_lat, a.out_lng = payload.lat, payload.lng
    a.out_accuracy, a.out_place = payload.accuracy, payload.place
    await db.flush()
    await _punch_notice(db, p, a, "out")
    background.add_task(nt.deliver_soon)
    return _att_out(a)


# ── notifications ─────────────────────────────────────────────────────────
def _note_out(n: Notification) -> dict[str, Any]:
    return {
        "id": str(n.id),
        "category": n.category,
        "event": n.event,
        "title": n.title,
        "body": n.body,
        "facts": n.facts,
        "link": n.link,
        "read": n.read_at is not None,
        "at": n.created_at.isoformat(),
        "email": n.email_status,
        "sent_at": n.sent_at.isoformat() if n.sent_at else None,
    }


@router.get("/notifications")
async def inbox(
    db: Db,
    p: Me,
    unread: bool = False,
    emailed: bool = False,
    q: Annotated[str | None, Query(max_length=100)] = None,
    category: Annotated[str | None, Query(pattern=f"^({'|'.join(CATEGORIES)})$")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, Any]:
    mine = [Notification.workspace_id == p.workspace_id, Notification.user_id == p.user_id]
    stmt = select(Notification).where(*mine)
    if unread:
        stmt = stmt.where(Notification.read_at.is_(None))
    if emailed:  # what reached (or is on its way to) their inbox
        stmt = stmt.where(Notification.email_status != "skipped")
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Notification.title.ilike(like), Notification.body.ilike(like)))
    if category:
        stmt = stmt.where(Notification.category == category)
    stmt = stmt.order_by(Notification.created_at.desc()).limit(limit).offset(offset)
    rows = (await db.execute(stmt)).scalars().all()
    count = (
        await db.execute(select(func.count()).where(*mine, Notification.read_at.is_(None)))
    ).scalar_one()
    return {"items": [_note_out(n) for n in rows], "unread": int(count)}


class ReadIn(BaseModel):
    ids: list[uuid.UUID] = Field(default_factory=list, max_length=200)
    all: bool = False


@router.post("/notifications/read")
async def mark_read(payload: ReadIn, db: Db, p: Me) -> dict[str, int]:
    where = [
        Notification.workspace_id == p.workspace_id,
        Notification.user_id == p.user_id,
        Notification.read_at.is_(None),
    ]
    if not payload.all:
        if not payload.ids:
            return {"marked": 0}
        where.append(Notification.id.in_(payload.ids))
    result = await db.execute(update(Notification).where(*where).values(read_at=datetime.now(UTC)))
    return {"marked": int(getattr(result, "rowcount", 0) or 0)}


@router.get("/notifications/preferences")
async def preferences(db: Db, p: Me) -> dict[str, Any]:
    rows = await db.execute(
        select(NotificationPreference.category, NotificationPreference.email).where(
            NotificationPreference.workspace_id == p.workspace_id,
            NotificationPreference.user_id == p.user_id,
        )
    )
    off = {c for c, on in rows if not on}
    return {
        "email": {c: c not in off for c in CATEGORIES},
        "labels": nt.LABEL,
        "manages_people": p.level >= levels.TEAM_LEAD,
    }


class PreferencesIn(BaseModel):
    email: dict[str, bool]

    @field_validator("email")
    @classmethod
    def _known(cls, value: dict[str, bool]) -> dict[str, bool]:
        if unknown := set(value) - set(CATEGORIES):
            raise ValueError(f"Unknown kind: {', '.join(sorted(unknown))}")
        return value


@router.put("/notifications/preferences")
async def set_preferences(payload: PreferencesIn, db: Db, p: Me) -> dict[str, Any]:
    for category, on in payload.email.items():
        row = (
            await db.execute(
                select(NotificationPreference).where(
                    NotificationPreference.user_id == p.user_id,
                    NotificationPreference.category == category,
                )
            )
        ).scalar_one_or_none()
        if row is None:
            db.add(
                NotificationPreference(
                    workspace_id=p.workspace_id,
                    created_by=p.user_id,
                    user_id=p.user_id,
                    category=category,
                    email=on,
                )
            )
        else:
            row.email = on
    await db.flush()
    return await preferences(db, p)


@router.get("/notifications/log")
async def delivery_log(
    db: Db,
    p: AdminUp,
    state: Annotated[str | None, Query(pattern="^(pending|sent|failed|skipped)$")] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, Any]:
    ours = Notification.workspace_id == p.workspace_id
    q = select(Notification).where(ours)
    if state:
        q = q.where(Notification.email_status == state)
    q = q.order_by(Notification.created_at.desc()).limit(limit).offset(offset)
    rows = (await db.execute(q)).scalars().all()
    since = datetime.now(UTC) - timedelta(days=7)
    counts = {
        s: int(n)
        for s, n in await db.execute(
            select(Notification.email_status, func.count())
            .where(ours, Notification.created_at >= since)
            .group_by(Notification.email_status)
        )
    }
    names = await _names(db, p.workspace_id, {n.user_id for n in rows})
    return {
        "last_7_days": {s: counts.get(s, 0) for s in ("sent", "pending", "failed", "skipped")},
        "items": [
            {
                "id": str(n.id),
                "to": names.get(n.user_id, ""),
                "category": n.category,
                "event": n.event,
                "title": n.title,
                "status": n.email_status,
                "attempts": n.attempts,
                "error": n.last_error,
                "at": n.created_at.isoformat(),
                "sent_at": n.sent_at.isoformat() if n.sent_at else None,
                "next_try": n.next_attempt_at.isoformat()
                if n.email_status == "pending" and n.next_attempt_at
                else None,
            }
            for n in rows
        ],
    }


class RetryIn(BaseModel):
    ids: list[uuid.UUID] = Field(default_factory=list, max_length=200)


@router.post("/notifications/log/retry")
async def retry(
    payload: RetryIn, db: Db, p: AdminUp, background: BackgroundTasks
) -> dict[str, int]:
    """Failed emails (all, or the ones given) go back in the queue now."""
    where = [Notification.workspace_id == p.workspace_id, Notification.email_status == "failed"]
    if payload.ids:
        where.append(Notification.id.in_(payload.ids))
    result = await db.execute(
        update(Notification)
        .where(*where)
        .values(email_status="pending", attempts=0, next_attempt_at=None, last_error=None)
    )
    background.add_task(nt.deliver_soon)
    return {"queued": int(getattr(result, "rowcount", 0) or 0)}


__all__ = ["router"]
