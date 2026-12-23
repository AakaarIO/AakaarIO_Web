"""Work sessions and their progress.

    GET    /api/v1/sessions              sessions the caller can see, with live progress
    POST   /api/v1/sessions              create                        Manager+ (company-wide: Admin+)
    GET    /api/v1/sessions/month        one month, week by week
    GET    /api/v1/sessions/{id}         live progress + saved reports
    PATCH  /api/v1/sessions/{id}         rename, goal, end date        its creator or Admin+
    POST   /api/v1/sessions/{id}/close   final report; carry over what's left
    DELETE /api/v1/sessions/{id}         only before it starts

Everyone in the team sees its session. How each person did is shown only for
people the caller manages (Manager and above).
"""

from __future__ import annotations

import calendar
import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.task import Task, TaskEvent
from apps.crm_api.models.team import Team, TeamMember
from apps.crm_api.models.work_session import SessionReport, WorkSession
from apps.crm_api.services import tracker
from apps.crm_api.services.work import Reach, day_of, reach_of, timeliness, today
from shared.audit.service import AuditService
from shared.auth_rbac import levels
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/sessions", tags=["sessions"])
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
Read = Annotated[Principal, Depends(require_permission("tasks", "read"))]
MAX_DAYS = 92


def _dates_ok(starts: date, ends: date) -> None:
    if ends < starts:
        raise ValueError("The session must end on or after the day it starts")
    if (ends - starts).days >= MAX_DAYS:
        raise ValueError(f"A session can be at most {MAX_DAYS} days long")


class SessionIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    goal: str | None = Field(default=None, max_length=2000)
    team_id: uuid.UUID | None = None
    starts_on: date
    ends_on: date

    @model_validator(mode="after")
    def _check(self) -> SessionIn:
        _dates_ok(self.starts_on, self.ends_on)
        return self


class SessionPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    goal: str | None = Field(default=None, max_length=2000)
    ends_on: date | None = None
    #: Who the session is for. None: the whole company (Admins and Owners only).
    team_id: uuid.UUID | None = None


class CloseIn(BaseModel):
    #: Open tasks move here. None: they stay on the task list without a session.
    carry_to: uuid.UUID | None = None


# ── access ────────────────────────────────────────────────────────────────
def _visible(p: Principal, reach: Reach) -> Any:
    if reach.manages is None:
        return WorkSession.workspace_id == p.workspace_id
    teams = select(TeamMember.team_id).where(
        TeamMember.workspace_id == p.workspace_id,
        or_(TeamMember.team_id.in_(reach.teams), TeamMember.user_id.in_(reach.manages)),
    )
    return (WorkSession.workspace_id == p.workspace_id) & or_(
        WorkSession.team_id.is_(None),
        WorkSession.team_id.in_(teams),
        WorkSession.created_by == p.user_id,
    )


def _can_manage(p: Principal, s: WorkSession) -> bool:
    return p.level >= levels.ADMIN or (p.level >= levels.MANAGER and s.created_by == p.user_id)


async def _team_choice(
    db: AsyncSession, p: Principal, reach: Reach, team_id: uuid.UUID | None
) -> Team | None:
    """The team a session may be for, by who is choosing it. None: the whole company."""
    if team_id is None:
        if p.level < levels.ADMIN:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                "Choose a team. Only an Admin can run a company-wide session",
            )
        return None
    team = await db.get(Team, team_id)
    if team is None or team.workspace_id != p.workspace_id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Team not found")
    members = set(
        (
            await db.execute(select(TeamMember.user_id).where(TeamMember.team_id == team.id))
        ).scalars()
    )
    if reach.manages is not None and not (members & reach.manages or p.user_id in members):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "You can only run sessions for teams your people are in"
        )
    return team


async def _session(
    db: AsyncSession, p: Principal, reach: Reach, session_id: uuid.UUID, *, manage: bool = False
) -> WorkSession:
    stmt = select(WorkSession).where(WorkSession.id == session_id, _visible(p, reach))
    s = (await db.execute(stmt.with_for_update() if manage else stmt)).scalar_one_or_none()
    if s is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Session not found")
    if manage and not _can_manage(p, s):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Only the person who made this session, or an Admin, can change it",
        )
    return s


# ── output ────────────────────────────────────────────────────────────────
def _trim(data: dict[str, Any], reach: Reach, names: dict[str, str]) -> dict[str, Any]:
    """Put names in, and drop per-person figures the caller may not see."""
    out = {k: v for k, v in data.items() if k != "people"}
    for key in ("finished", "late_tasks", "next_tasks"):
        out[key] = [
            {"id": r["id"], "title": r["title"], "assignee": names.get(r["assigned_to"] or "")}
            for r in data[key]
        ]
    if reach.level >= levels.MANAGER:
        out["people"] = [
            {
                "id": pid or None,
                "name": names.get(pid, "Former member") if pid else "Unassigned",
                "total": c.get("total", 0),
                "done": c.get("done", 0),
                "late": c.get("late", 0),
            }
            for pid, c in sorted(data["people"].items(), key=lambda kv: names.get(kv[0], "~"))
            if reach.manages is None
            or (pid and (uuid.UUID(pid) == reach.me or uuid.UUID(pid) in reach.manages))
        ]
    return out


async def _out(
    db: AsyncSession, p: Principal, reach: Reach, sessions: list[WorkSession], *, detail: bool
) -> list[dict[str, Any]]:
    tasks = await tracker.tasks_of(db, [s.id for s in sessions])
    team_ids = {s.team_id for s in sessions if s.team_id}
    teams = {
        t.id: t.name
        for t in (await db.execute(select(Team).where(Team.id.in_(team_ids)))).scalars()
    }
    reports: list[SessionReport] = []
    if detail:
        reports = list(
            (
                await db.execute(
                    select(SessionReport)
                    .where(SessionReport.session_id.in_([s.id for s in sessions]))
                    .order_by(SessionReport.as_of, SessionReport.kind != "mid_week")
                )
            ).scalars()
        )
    finals: dict[uuid.UUID, dict[str, Any]] = {}
    closed = [s.id for s in sessions if s.closed_at]
    if closed:  # a closed session shows how it ended, not what its tasks became later
        rows = await db.execute(
            select(SessionReport).where(
                SessionReport.session_id.in_(closed), SessionReport.kind == "final"
            )
        )
        finals = {r.session_id: r.data for r in rows.scalars()}
    live = {
        s.id: finals.get(s.id)
        or tracker.measure(s, tasks[s.id], as_of=today(), until=datetime.now(UTC))
        for s in sessions
    }
    ids: set[str] = set()
    for data in [*live.values(), *(r.data for r in reports)]:
        ids |= set(data["people"])
        for key in ("finished", "late_tasks", "next_tasks"):
            ids |= {r["assigned_to"] for r in data[key] if r["assigned_to"]}
    names = await tracker.people_names(db, ids)
    out = []
    for s in sessions:
        row: dict[str, Any] = {
            "id": str(s.id),
            "name": s.name,
            "goal": s.goal,
            "team": {"id": str(s.team_id), "name": teams.get(s.team_id, "")} if s.team_id else None,
            "starts_on": s.starts_on.isoformat(),
            "ends_on": s.ends_on.isoformat(),
            "days": (s.ends_on - s.starts_on).days + 1,
            "state": tracker.state_of(s),
            "can_manage": _can_manage(p, s),
            "progress": _trim(live[s.id], reach, names),
        }
        if detail:
            mine = [r for r in reports if r.session_id == s.id]
            have = {(r.kind, r.week) for r in mine}
            row["reports"] = [
                {
                    "kind": r.kind,
                    "week": r.week,
                    "as_of": r.as_of.isoformat(),
                    **_trim(r.data, reach, names),
                }
                for r in mine
            ]
            people = await tracker.team_of(db, s)
            load: dict[uuid.UUID, list[int]] = {}
            for t in tasks[s.id]:
                if t.assigned_to is not None:
                    counts = load.setdefault(t.assigned_to, [0, 0])
                    counts[0] += 1
                    counts[1] += t.stage == "done"
            row["members"] = [
                {
                    "id": str(u.id),
                    "name": u.full_name or u.email,
                    "role": role,
                    "tasks": load.get(u.id, [0, 0])[0],
                    "done": load.get(u.id, [0, 0])[1],
                }
                for u, role in people
            ]
            row["next_report"] = next(
                (
                    {"kind": c.kind, "week": c.week, "as_of": c.as_of.isoformat()}
                    for c in tracker.checkpoints(s)
                    if (c.kind, c.week) not in have and s.closed_at is None
                ),
                None,
            )
        out.append(row)
    return out


# ── routes ────────────────────────────────────────────────────────────────
@router.get("")
async def list_sessions(db: Db, p: Read) -> list[dict[str, Any]]:
    reach = await reach_of(db, p)
    rows = (
        await db.execute(
            select(WorkSession)
            .where(_visible(p, reach))
            .order_by(WorkSession.closed_at.is_not(None), WorkSession.starts_on.desc())
            .limit(100)
        )
    ).scalars()
    return await _out(db, p, reach, list(rows), detail=False)


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_session(payload: SessionIn, db: Db, p: Read) -> dict[str, Any]:
    if p.level < levels.MANAGER:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "A Manager or above creates sessions")
    reach = await reach_of(db, p)
    await _team_choice(db, p, reach, payload.team_id)
    s = WorkSession(workspace_id=p.workspace_id, created_by=p.user_id, **payload.model_dump())
    db.add(s)
    await db.flush()
    await AuditService(db, p.workspace_id).record(
        action="session.created",
        entity_type="session",
        entity_id=s.id,
        actor_id=p.user_id,
        after={"name": s.name, "starts_on": str(s.starts_on), "ends_on": str(s.ends_on)},
    )
    return (await _out(db, p, reach, [s], detail=True))[0]


@router.get("/month")
async def month(
    db: Db, p: Read, month: Annotated[str, Query(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")]
) -> dict[str, Any]:
    """Work due and finished in each week of a month: your own for an Employee,
    the people you manage (and you) otherwise."""
    reach = await reach_of(db, p)
    year, number = map(int, month.split("-"))
    first = date(year, number, 1)
    last = date(year, number, calendar.monthrange(year, number)[1])
    stmt = select(Task).where(Task.workspace_id == p.workspace_id)
    if reach.manages is not None:
        stmt = stmt.where(Task.assigned_to.in_(reach.manages | {reach.me}))
    rows = list(
        (
            await db.execute(
                stmt.where(
                    or_(
                        Task.due_date.between(first, last),
                        Task.completed_at
                        >= datetime.combine(first - timedelta(days=1), datetime.min.time(), UTC),
                    )
                )
            )
        ).scalars()
    )
    weeks = []
    start = first
    while start <= last:
        end = min(start + timedelta(days=6 - start.weekday()), last)
        done = [t for t in rows if t.completed_at and start <= day_of(t.completed_at) <= end]
        due = [t for t in rows if t.due_date and start <= t.due_date <= end]
        weeks.append(
            {
                "starts_on": start.isoformat(),
                "ends_on": end.isoformat(),
                "due": len(due),
                "done": len(done),
                "on_time": sum(timeliness(t) in ("early", "on_time") for t in done),
                "late": sum(timeliness(t) == "late" for t in done),
                "missed": sum(
                    1 for t in due if t.submitted_at is None and t.due_date and t.due_date < today()
                ),
            }
        )
        start = end + timedelta(days=1)
    found = (
        await db.execute(
            select(WorkSession)
            .where(_visible(p, reach), WorkSession.starts_on <= last, WorkSession.ends_on >= first)
            .order_by(WorkSession.starts_on)
        )
    ).scalars()
    return {
        "month": month,
        "weeks": weeks,
        "sessions": await _out(db, p, reach, list(found), detail=False),
    }


@router.get("/{session_id}")
async def get_one(session_id: uuid.UUID, db: Db, p: Read) -> dict[str, Any]:
    reach = await reach_of(db, p)
    s = await _session(db, p, reach, session_id)
    if s.closed_at is None:
        await tracker.save_due_reports(db, s)
    return (await _out(db, p, reach, [s], detail=True))[0]


@router.patch("/{session_id}")
async def change(session_id: uuid.UUID, payload: SessionPatch, db: Db, p: Read) -> dict[str, Any]:
    reach = await reach_of(db, p)
    s = await _session(db, p, reach, session_id, manage=True)
    if s.closed_at is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "This session is closed")
    before = {"name": s.name, "ends_on": str(s.ends_on), "team_id": str(s.team_id or "")}
    if "team_id" in payload.model_fields_set and payload.team_id != s.team_id:
        team = await _team_choice(db, p, reach, payload.team_id)
        if team is not None:
            # Open work must already be with the team, or it would go to people
            # who can no longer see the session.
            outside = (
                await db.execute(
                    select(Task.id).where(
                        Task.session_id == s.id,
                        Task.stage != "done",
                        Task.assigned_to.is_not(None),
                        Task.assigned_to.not_in(
                            select(TeamMember.user_id).where(TeamMember.team_id == team.id)
                        ),
                    )
                )
            ).all()
            if outside:
                n = len(outside)
                raise HTTPException(
                    status.HTTP_409_CONFLICT,
                    f"{n} open {'task is' if n == 1 else 'tasks are'} given to people outside "
                    f"the {team.name} team. Give {'it' if n == 1 else 'them'} to someone in "
                    "the team first",
                )
        s.team_id = payload.team_id
    if payload.name is not None:
        s.name = payload.name
    if "goal" in payload.model_fields_set:
        s.goal = payload.goal
    if payload.ends_on is not None and payload.ends_on != s.ends_on:
        try:
            _dates_ok(s.starts_on, payload.ends_on)
        except ValueError as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
        await tracker.save_due_reports(db, s)  # under the dates they were promised for
        if min(s.ends_on, payload.ends_on) < today():
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                "The end date can only move between today and later, before it ends",
            )
        s.ends_on = payload.ends_on
    await db.flush()
    await AuditService(db, p.workspace_id).record(
        action="session.changed",
        entity_type="session",
        entity_id=s.id,
        actor_id=p.user_id,
        before=before,
        after={"name": s.name, "ends_on": str(s.ends_on), "team_id": str(s.team_id or "")},
    )
    return (await _out(db, p, reach, [s], detail=True))[0]


@router.post("/{session_id}/close")
async def close(session_id: uuid.UUID, payload: CloseIn, db: Db, p: Read) -> dict[str, Any]:
    reach = await reach_of(db, p)
    s = await _session(db, p, reach, session_id, manage=True)
    if s.closed_at is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "This session is already closed")
    if tracker.state_of(s) == "upcoming":
        raise HTTPException(
            status.HTTP_409_CONFLICT, "This session hasn't started. Delete it instead"
        )
    target = None
    if payload.carry_to is not None:
        target = await _session(db, p, reach, payload.carry_to, manage=True)
        if target.id == s.id or target.closed_at is not None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Choose another open session")
    await tracker.save_due_reports(db, s, closing=True)
    now = datetime.now(UTC)
    open_tasks = (
        await db.execute(
            select(Task).where(Task.session_id == s.id, Task.stage != "done").with_for_update()
        )
    ).scalars()
    moved = 0
    for t in open_tasks:
        t.session_id = target.id if target else None
        t.session_added_at = now if target else None
        db.add(
            TaskEvent(
                workspace_id=p.workspace_id,
                created_by=p.user_id,
                task_id=t.id,
                kind="session_id",
                before=str(s.id),
                after=str(target.id) if target else None,
            )
        )
        moved += 1
    s.closed_at = now
    await db.flush()
    await AuditService(db, p.workspace_id).record(
        action="session.closed",
        entity_type="session",
        entity_id=s.id,
        actor_id=p.user_id,
        after={"name": s.name, "carried_over": moved if target else 0},
    )
    return (await _out(db, p, reach, [s], detail=True))[0]


@router.delete("/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete(session_id: uuid.UUID, db: Db, p: Read) -> None:
    s = await _session(db, p, await reach_of(db, p), session_id, manage=True)
    if tracker.state_of(s) != "upcoming":
        raise HTTPException(
            status.HTTP_409_CONFLICT, "It has already started. Close it to keep its record"
        )
    await AuditService(db, p.workspace_id).record(
        action="session.deleted",
        entity_type="session",
        entity_id=s.id,
        actor_id=p.user_id,
        before={"name": s.name},
    )
    await db.delete(s)
    await db.flush()


__all__ = ["router"]
