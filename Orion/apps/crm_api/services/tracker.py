"""Session progress: the live figures and the reports saved along the way.

A session is split into weeks counted from its first day. Two reports are kept
per week, the mid-week check (end of day 3) and the week's summary, plus a
final one when the session ends. Each is saved once with the figures as they
stood, so later edits never rewrite an earlier report.

The scheduler saves them hourly (workers/session_worker). Opening a session
saves any that are due too, so a stopped scheduler never loses one.
"""

from __future__ import annotations

import uuid
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.task import Task
from apps.crm_api.models.team import TeamMember
from apps.crm_api.models.work_session import SessionReport, WorkSession
from apps.crm_api.services.work import end_of, start_of, today
from shared.db.models.user import User

MID_WEEK_DAY = 3
LIST_LIMIT = 30
# A little behind is normal; this far behind is worth a warning.
BEHIND = 15


@dataclass(frozen=True, slots=True)
class Checkpoint:
    kind: str  # mid_week · week · final
    week: int
    starts: date
    as_of: date


def working_days(first: date, last: date) -> int:
    """Monday to Saturday."""
    return sum((first + timedelta(days=n)).weekday() != 6 for n in range((last - first).days + 1))


def checkpoints(session: WorkSession) -> list[Checkpoint]:
    out: list[Checkpoint] = []
    starts, week = session.starts_on, 1
    while starts <= session.ends_on:
        ends = min(starts + timedelta(days=6), session.ends_on)
        mid = starts + timedelta(days=MID_WEEK_DAY - 1)
        if mid < ends:
            out.append(Checkpoint("mid_week", week, starts, mid))
        out.append(Checkpoint("week", week, starts, ends))
        starts, week = ends + timedelta(days=1), week + 1
    out.append(Checkpoint("final", 0, session.starts_on, session.ends_on))
    return out


def state_of(session: WorkSession) -> str:
    if session.closed_at is not None:
        return "closed"
    now = today()
    return (
        "upcoming" if now < session.starts_on else "active" if now <= session.ends_on else "ended"
    )


def _count(n: int, one: str, many: str | None = None) -> str:
    return f"{n} {one if n == 1 else many or one + 's'}"


def measure(
    session: WorkSession,
    tasks: Iterable[Task],
    *,
    as_of: date,
    since: date | None = None,
    until: datetime | None = None,
) -> dict[str, Any]:
    """Progress at the end of `as_of` (or at `until`), listing what finished since `since`."""
    cut = until or end_of(as_of)
    since_at = start_of(since or session.starts_on)
    planned_by = end_of(session.starts_on)
    scope = [t for t in tasks if t.session_added_at is None or t.session_added_at < cut]

    def done(t: Task) -> bool:
        return t.completed_at is not None and t.completed_at < cut

    def handed_in(t: Task) -> bool:
        return t.submitted_at is not None and t.submitted_at < cut

    finished = [t for t in scope if done(t)]
    waiting = [t for t in scope if handed_in(t) and not done(t)]
    remaining = [t for t in scope if not handed_in(t)]
    late = [t for t in remaining if t.due_date and end_of(t.due_date) <= cut]
    recent = [t for t in finished if t.completed_at and t.completed_at >= since_at]

    total = len(scope)
    percent = round(100 * len(finished) / total) if total else 0
    elapsed = (
        working_days(session.starts_on, min(as_of, session.ends_on))
        if as_of >= session.starts_on
        else 0
    )
    expected = round(100 * elapsed / max(1, working_days(session.starts_on, session.ends_on)))
    handed_percent = 100 * (len(finished) + len(waiting)) / total if total else 0
    health = (
        "empty"
        if not total
        else "complete"
        if len(finished) == total
        else "at_risk"
        if late or handed_percent < expected - BEHIND
        else "on_track"
    )

    def listed(rows: list[Task]) -> list[dict[str, Any]]:
        return [
            {
                "id": str(t.id),
                "title": t.title,
                "assigned_to": str(t.assigned_to) if t.assigned_to else None,
            }
            for t in rows[:LIST_LIMIT]
        ]

    people: dict[str, Counter[str]] = {}
    for bucket, rows in (("done", finished), ("late", late), ("total", scope)):
        for t in rows:
            people.setdefault(str(t.assigned_to or ""), Counter())[bucket] += 1

    if not total:
        summary = "No tasks were planned into this session yet."
    else:
        parts = [
            f"{len(recent)} finished this period",
            f"{len(finished)} of {_count(total, 'task')} done overall",
        ]
        if waiting:
            parts.append(f"{len(waiting)} waiting for approval")
        if late:
            parts.append(f"{len(late)} overdue")
        summary = ", ".join(parts) + "."
        if remaining and as_of >= session.ends_on:
            summary += f" {_count(len(remaining), 'task')} unfinished."
        elif remaining:
            summary += f" {_count(len(remaining), 'task')} still to finish."
    return {
        "total": total,
        "added_later": sum(
            1 for t in scope if t.session_added_at and t.session_added_at >= planned_by
        ),
        "done": len(finished),
        "done_in_period": len(recent),
        "review": len(waiting),
        "late": len(late),
        "remaining": len(remaining),
        "percent": percent,
        "expected": min(100, expected),
        "health": health,
        "summary": summary,
        "finished": listed(recent),
        "late_tasks": listed(late),
        "next_tasks": listed([t for t in remaining if t not in late]),
        "people": {k: dict(v) for k, v in people.items()},
    }


async def tasks_of(
    db: AsyncSession, session_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, list[Task]]:
    out: dict[uuid.UUID, list[Task]] = {i: [] for i in session_ids}
    rows = await db.execute(
        select(Task)
        .where(Task.session_id.in_(out))
        .order_by(Task.due_date.asc().nulls_last(), Task.title)
    )
    for t in rows.scalars():
        if t.session_id is not None:
            out[t.session_id].append(t)
    return out


async def save_due_reports(db: AsyncSession, session: WorkSession, *, closing: bool = False) -> int:
    """Save every report whose moment has passed. Returns how many were new."""
    now = today()
    have = {
        (r.kind, r.week)
        for r in await db.execute(
            select(SessionReport.kind, SessionReport.week).where(
                SessionReport.session_id == session.id
            )
        )
    }
    due = [
        c
        for c in checkpoints(session)
        if (c.kind, c.week) not in have
        and (
            c.as_of < now
            or (closing and (c.kind == "final" or (c.kind == "week" and c.starts <= now)))
        )
    ]
    if not due:
        return 0
    tasks = (await tasks_of(db, [session.id]))[session.id]
    for c in due:
        early = closing and c.as_of >= now  # closed before its last day: the figures are today's
        as_of = now if early else c.as_of
        data = measure(
            session, tasks, as_of=as_of, since=c.starts, until=datetime.now(UTC) if early else None
        )
        # Two people opening the session at once save the same report; the first wins.
        await db.execute(
            insert(SessionReport)
            .values(
                workspace_id=session.workspace_id,
                session_id=session.id,
                kind=c.kind,
                week=c.week,
                as_of=as_of,
                data=data,
            )
            .on_conflict_do_nothing(constraint="uq_session_reports_session_id_kind_week")
        )
    await db.flush()
    return len(due)


async def save_all_due(db: AsyncSession) -> int:
    """Every open session in every workspace (the scheduler's job)."""
    sessions = (
        await db.execute(
            select(WorkSession).where(
                WorkSession.closed_at.is_(None), WorkSession.starts_on <= today()
            )
        )
    ).scalars()
    return sum([await save_due_reports(db, s) for s in sessions])


async def team_of(db: AsyncSession, session: WorkSession) -> list[tuple[User, str | None]]:
    """Who works in a session: its team's active members, leads first. A
    company-wide session (no team) has everyone active in the workspace, with
    no role."""
    if session.team_id is None:
        rows = await db.execute(
            select(User)
            .where(User.workspace_id == session.workspace_id, User.is_active.is_(True))
            .order_by(User.full_name, User.email)
        )
        return [(u, None) for u in rows.scalars()]
    rows = await db.execute(
        select(User, TeamMember.role)
        .join(TeamMember, TeamMember.user_id == User.id)
        .where(TeamMember.team_id == session.team_id, User.is_active.is_(True))
        .order_by(TeamMember.role != "lead", User.full_name, User.email)
    )
    return [(u, role) for u, role in rows.tuples()]


async def people_names(db: AsyncSession, ids: Iterable[str]) -> dict[str, str]:
    wanted = {uuid.UUID(i) for i in ids if i}
    rows = await db.execute(select(User).where(User.id.in_(wanted)))
    return {str(u.id): u.full_name or u.email for u in rows.scalars()}


__all__ = [
    "checkpoints",
    "measure",
    "people_names",
    "save_all_due",
    "save_due_reports",
    "state_of",
    "tasks_of",
    "team_of",
    "working_days",
]
