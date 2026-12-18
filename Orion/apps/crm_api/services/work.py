"""Who may see and change which work, and how on-time is measured.

Tasks, sessions and performance all ask `Reach` the same questions, so the
rules live in one place:

    see      your own and your teams' work, plus your reporting line (Manager);
             Admins and Owners see everything
    manage   people you are responsible for: your reporting line (Manager),
             the members of teams you lead who are below you (Team Lead)
    approve  finished work of people you manage; Managers and above may close
             their own, everyone else's goes to review first
"""

from __future__ import annotations

import uuid
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta, tzinfo

from sqlalchemy import ColumnElement, and_, or_, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.task import Task
from apps.crm_api.models.team import TeamMember
from apps.crm_api.models.work_session import WorkSession
from shared.auth_rbac import levels
from shared.auth_rbac.service import Principal
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.timezones import DEFAULT_ZONE, zone

# Days are calendar days in the reader's zone (shared/timezones.py picks it:
# user, then workspace, then Asia/Kolkata). IST is that last fallback, and what
# background jobs with no reader use.
IST = DEFAULT_ZONE
SIZE_POINTS = {"S": 1, "M": 2, "L": 3}

# The zone of whoever this request is for; `reach_of` sets it, so "today",
# "overdue" and day boundaries follow the person asking.
_zone: ContextVar[tzinfo] = ContextVar("orion_reader_zone", default=DEFAULT_ZONE)


def current_zone() -> tzinfo:
    return _zone.get()


def use_zone(tz: tzinfo) -> None:
    _zone.set(tz)


def today(tz: tzinfo | None = None) -> date:
    return datetime.now(tz or _zone.get()).date()


def day_of(moment: datetime, tz: tzinfo | None = None) -> date:
    return moment.astimezone(tz or _zone.get()).date()


def end_of(day: date, tz: tzinfo | None = None) -> datetime:
    """The first instant after `day`."""
    return datetime.combine(day + timedelta(days=1), time.min, tz or _zone.get()).astimezone(UTC)


def start_of(day: date, tz: tzinfo | None = None) -> datetime:
    return datetime.combine(day, time.min, tz or _zone.get()).astimezone(UTC)


async def zone_of(
    db: AsyncSession, workspace_id: uuid.UUID, user_id: uuid.UUID | None = None
) -> tzinfo:
    """The zone this person reads times in: theirs, else the workspace's, else IST."""
    row = (
        await db.execute(
            select(User.timezone, Workspace.timezone)
            .select_from(Workspace)
            .outerjoin(User, and_(User.id == user_id, User.workspace_id == Workspace.id))
            .where(Workspace.id == workspace_id)
        )
    ).first()
    return zone(*row) if row else zone()


def days_late(task: Task) -> int | None:
    """Days after the original due date the work was handed in (negative: early).
    None when it isn't finished or never had a due date."""
    handed_in = task.submitted_at or task.completed_at
    if handed_in is None or task.original_due_date is None:
        return None
    return (day_of(handed_in) - task.original_due_date).days


def timeliness(task: Task) -> str | None:
    late = days_late(task)
    if late is None:
        return None
    return "late" if late > 0 else "early" if late < 0 else "on_time"


@dataclass(frozen=True, slots=True)
class Reach:
    me: uuid.UUID
    level: int
    workspace_id: uuid.UUID
    #: People this caller is responsible for (themselves excluded). None: everyone.
    manages: frozenset[uuid.UUID] | None
    #: Everyone in a team they belong to. Their work is visible, not editable.
    teammates: frozenset[uuid.UUID]
    teams: frozenset[uuid.UUID]

    @property
    def everything(self) -> bool:
        return self.manages is None

    # ── people ────────────────────────────────────────────────────────────
    def is_responsible_for(self, user_id: uuid.UUID | None) -> bool:
        return self.manages is None or (user_id is not None and user_id in self.manages)

    def may_assign(self, user_id: uuid.UUID) -> bool:
        return user_id == self.me or self.is_responsible_for(user_id)

    def sees_performance_of(self, user: User) -> bool:
        """Your own; as a Manager or above, people you manage. An Admin sees
        everyone but the Owner."""
        if user.workspace_id != self.workspace_id:
            return False
        if user.id == self.me or self.level == levels.OWNER:
            return True
        if self.level < levels.MANAGER or user.level == levels.OWNER:
            return False
        return self.is_responsible_for(user.id)

    # ── tasks ─────────────────────────────────────────────────────────────
    def visible(self) -> ColumnElement[bool]:
        if self.manages is None:
            return true()
        return or_(
            Task.assigned_to.in_(self.manages | self.teammates | {self.me}),
            Task.created_by == self.me,
            # Nobody's yet (e.g. a reported bug): it reaches the reporter's
            # leads and managers, and their team's board, not just the Admins.
            and_(
                Task.assigned_to.is_(None),
                Task.created_by.in_(self.manages | self.teammates),
            ),
            Task.session_id.in_(
                select(WorkSession.id).where(
                    WorkSession.workspace_id == self.workspace_id,
                    WorkSession.team_id.in_(self.teams),
                )
            ),
        )

    def may_edit(self, task: Task) -> bool:
        """Title, due date, assignee… — everything but just moving it along."""
        if self.is_responsible_for(task.assigned_to):
            return True
        if (
            task.assigned_to is None
            and task.created_by is not None
            and (self.is_responsible_for(task.created_by))
        ):
            return True  # so whoever runs the reporter's work can hand it out
        mine = task.assigned_to in (None, self.me)
        return mine and (
            task.created_by == self.me
            or (self.level >= levels.MANAGER and task.assigned_to == self.me)
        )

    def may_move(self, task: Task) -> bool:
        return task.assigned_to == self.me or self.may_edit(task)

    def may_approve(self, task: Task) -> bool:
        if self.manages is None:
            return True
        if task.assigned_to == self.me or task.assigned_to is None:
            return self.level >= levels.MANAGER and self.may_edit(task)
        return self.is_responsible_for(task.assigned_to)


async def reach_of(db: AsyncSession, p: Principal) -> Reach:
    use_zone(await zone_of(db, p.workspace_id, p.user_id))
    rows = (
        await db.execute(
            select(TeamMember.team_id, TeamMember.role).where(
                TeamMember.workspace_id == p.workspace_id, TeamMember.user_id == p.user_id
            )
        )
    ).all()
    teams = {r.team_id for r in rows}
    led = {r.team_id for r in rows if r.role == "lead"}
    members = (
        await db.execute(
            select(TeamMember.team_id, User.id, User.level)
            .join(User, User.id == TeamMember.user_id)
            .where(TeamMember.team_id.in_(teams))
        )
    ).all()
    manages: set[uuid.UUID] | None = set()
    if p.level >= levels.ADMIN:
        manages = None
    elif p.level == levels.MANAGER:
        manages = await levels.reporting_line(db, p.workspace_id, p.user_id)
    elif p.level == levels.TEAM_LEAD:
        manages = {m.id for m in members if m.team_id in led and m.level < p.level}
    return Reach(
        me=p.user_id,
        level=p.level,
        workspace_id=p.workspace_id,
        manages=None if manages is None else frozenset(manages),
        teammates=frozenset(m.id for m in members) - {p.user_id},
        teams=frozenset(teams),
    )


__all__ = [
    "IST",
    "SIZE_POINTS",
    "Reach",
    "current_zone",
    "day_of",
    "days_late",
    "end_of",
    "reach_of",
    "start_of",
    "timeliness",
    "today",
    "use_zone",
    "zone_of",
]
