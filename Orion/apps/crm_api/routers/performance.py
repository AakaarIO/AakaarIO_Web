"""How people's work is going: finished, early, on time, late.

    GET /api/v1/performance             everyone the caller manages    Manager+
    GET /api/v1/performance/me          your own                       anyone
    GET /api/v1/performance/{user_id}   one person's profile           Manager+, within reach

Rules that keep it fair:
* Late is judged against the *original* due date and when work was handed in,
  not when it was approved. Extensions are counted and shown.
* Work that is reopened or sent back stops counting as finished until it is
  finished again.
* Tasks without a due date count as finished but not as on time or late.
* Task size is shown beside the count, so many small tasks don't outrank fewer
  large ones. Nothing here ranks people.

Opening someone else's profile is recorded in the audit log.
"""

from __future__ import annotations

import uuid
from datetime import date, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.task import Task, TaskEvent
from apps.crm_api.services.work import (
    SIZE_POINTS,
    day_of,
    days_late,
    end_of,
    reach_of,
    start_of,
    timeliness,
    today,
)
from shared.audit.service import AuditService
from shared.auth_rbac import levels
from shared.auth_rbac.dependencies import get_current_principal
from shared.auth_rbac.service import Principal
from shared.db.models.user import User
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/performance", tags=["performance"])
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
Anyone = Annotated[Principal, Depends(get_current_principal)]
ManagerUp = Annotated[Principal, Depends(levels.require_level(levels.MANAGER))]
Days = Annotated[int, Query(ge=7, le=366)]
TREND_WEEKS = 8


def _metrics(tasks: list[Task], extensions: int, first: date, last: date) -> dict[str, Any]:
    done = [t for t in tasks if t.completed_at and first <= day_of(t.completed_at) <= last]
    marks = [timeliness(t) for t in done]
    delays = [d for t in done if (d := days_late(t)) is not None and d > 0]
    judged = sum(m is not None for m in marks)
    in_time = marks.count("early") + marks.count("on_time")
    open_ = [t for t in tasks if t.stage != "done"]
    return {
        "done": len(done),
        "points": sum(SIZE_POINTS[t.size] for t in done),
        "early": marks.count("early"),
        "on_time": marks.count("on_time"),
        "late": marks.count("late"),
        "no_due_date": marks.count(None),
        # None rather than 0%: nothing to judge is not the same as always late
        "on_time_percent": round(100 * in_time / judged) if judged else None,
        "average_delay_days": round(sum(delays) / len(delays), 1) if delays else 0,
        "open": len(open_),
        "overdue": sum(
            1 for t in open_ if t.submitted_at is None and t.due_date and t.due_date < today()
        ),
        "in_review": sum(t.stage == "review" for t in open_),
        "sent_back": sum(t.sent_back for t in tasks if t in done or t in open_),
        "extensions": extensions,
    }


async def _load(
    db: AsyncSession, people: list[uuid.UUID], first: date
) -> tuple[dict[uuid.UUID, list[Task]], dict[uuid.UUID, int]]:
    tasks: dict[uuid.UUID, list[Task]] = {i: [] for i in people}
    rows = await db.execute(
        select(Task).where(
            Task.assigned_to.in_(people),
            or_(Task.stage != "done", Task.completed_at >= start_of(first)),
        )
    )
    for t in rows.scalars():
        if t.assigned_to is not None:
            tasks[t.assigned_to].append(t)
    extensions: dict[uuid.UUID, int] = dict.fromkeys(people, 0)
    moved = await db.execute(
        select(Task.assigned_to, TaskEvent.before, TaskEvent.after)
        .join(TaskEvent, TaskEvent.task_id == Task.id)
        .where(
            Task.assigned_to.in_(people),
            TaskEvent.kind == "due_date",
            TaskEvent.created_at >= start_of(first),
        )
    )
    for who, before, after in moved:
        if before and (after is None or after > before):  # ISO dates sort as text
            extensions[who] += 1
    return tasks, extensions


async def _profile(db: AsyncSession, user: User, days: int) -> dict[str, Any]:
    last = today()
    first = last - timedelta(days=days - 1)
    this_week = last - timedelta(days=last.weekday())
    oldest = this_week - timedelta(weeks=TREND_WEEKS - 1)
    tasks, extensions = await _load(db, [user.id], min(first, oldest))
    mine = tasks[user.id]
    if oldest < first:  # extensions were loaded for the trend's longer window
        extensions = (await _load(db, [user.id], first))[1]
    trend = []
    for n in range(TREND_WEEKS):
        start = oldest + timedelta(weeks=n)
        done = [
            t
            for t in mine
            if t.completed_at
            and start_of(start) <= t.completed_at < end_of(start + timedelta(days=6))
        ]
        marks = [timeliness(t) for t in done]
        trend.append(
            {
                "week": start.isoformat(),
                "done": len(done),
                "in_time": marks.count("early") + marks.count("on_time"),
                "late": marks.count("late"),
            }
        )
    recent = sorted(
        (t for t in mine if t.completed_at and day_of(t.completed_at) >= first),
        key=lambda t: t.completed_at,  # type: ignore[arg-type,return-value]
        reverse=True,
    )
    return {
        "id": str(user.id),
        "name": user.full_name or user.email,
        "email": user.email,
        "level": user.level,
        "from": first.isoformat(),
        "to": last.isoformat(),
        **_metrics(mine, extensions[user.id], first, last),
        "trend": trend,
        "recent": [
            {
                "id": str(t.id),
                "title": t.title,
                "size": t.size,
                "kind": t.kind,
                "original_due_date": t.original_due_date.isoformat()
                if t.original_due_date
                else None,
                "handed_in": day_of(t.submitted_at or t.completed_at).isoformat(),  # type: ignore[arg-type]
                "timeliness": timeliness(t),
                "days_late": days_late(t),
                "extended": t.due_date != t.original_due_date,
            }
            for t in recent[:20]
        ],
    }


def _may_see(p: Principal, user: User, manages: frozenset[uuid.UUID] | None) -> bool:
    if user.workspace_id != p.workspace_id:
        return False
    if user.id == p.user_id or p.level == levels.OWNER:
        return True
    if user.level == levels.OWNER:  # an Admin sees everyone but the Owner
        return False
    return manages is None or user.id in manages


@router.get("")
async def everyone(db: Db, p: ManagerUp, days: Days = 30) -> dict[str, Any]:
    reach = await reach_of(db, p)
    users = [
        u
        for u in (
            await db.execute(
                select(User)
                .where(User.workspace_id == p.workspace_id, User.is_active.is_(True))
                .order_by(User.full_name, User.email)
            )
        ).scalars()
        if _may_see(p, u, reach.manages)
    ]
    last = today()
    first = last - timedelta(days=days - 1)
    tasks, extensions = await _load(db, [u.id for u in users], first)
    return {
        "from": first.isoformat(),
        "to": last.isoformat(),
        "people": [
            {
                "id": str(u.id),
                "name": u.full_name or u.email,
                "level": u.level,
                **_metrics(tasks[u.id], extensions[u.id], first, last),
            }
            for u in users
        ],
    }


@router.get("/me")
async def mine(db: Db, p: Anyone, days: Days = 30) -> dict[str, Any]:
    user = await db.get(User, p.user_id)
    assert user is not None  # the principal was just loaded from it
    return await _profile(db, user, days)


@router.get("/{user_id}")
async def one(user_id: uuid.UUID, db: Db, p: ManagerUp, days: Days = 30) -> dict[str, Any]:
    user = await db.get(User, user_id)
    if user is None or not _may_see(p, user, (await reach_of(db, p)).manages):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Person not found")
    if user.id != p.user_id:
        await AuditService(db, p.workspace_id).record(
            action="performance.viewed", entity_type="user", entity_id=user.id, actor_id=p.user_id
        )
    return await _profile(db, user, days)


__all__ = ["router"]
