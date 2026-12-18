"""Personal habits. Private: everyone sees and changes only their own.

    GET    /api/v1/habits                 your habits, streaks and the last 12 weeks
    POST   /api/v1/habits                 add one
    PATCH  /api/v1/habits/{id}            rename, recolour, archive
    DELETE /api/v1/habits/{id}            remove it and its history
    POST   /api/v1/habits/{id}/days/{day} done that day (toggle with DELETE)

Days follow India time; you can mark today and the 14 days before it.
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.habit import Habit, HabitCheck
from apps.crm_api.services.work import today
from shared.auth_rbac.dependencies import get_current_principal
from shared.auth_rbac.service import Principal
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/habits", tags=["habits"])
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
Me = Annotated[Principal, Depends(get_current_principal)]

WEEKS = 12
BACKFILL = 14
MAX_HABITS = 30
COLOR = "^(primary|info|success|warning|rose|violet)$"


def _streaks(days: set[date], now: date) -> tuple[int, int]:
    """(current, best). Current counts back from today, or from yesterday if
    today isn't done yet, so an unfinished today doesn't break the streak."""
    current, d = 0, now if now in days else now - timedelta(days=1)
    while d in days:
        current, d = current + 1, d - timedelta(days=1)
    best = run = 0
    prev: date | None = None
    for x in sorted(days):
        run = run + 1 if prev and x - prev == timedelta(days=1) else 1
        best, prev = max(best, run), x
    return current, best


async def _mine(db: AsyncSession, p: Principal, habit_id: uuid.UUID) -> Habit:
    h = await db.get(Habit, habit_id)
    if h is None or h.workspace_id != p.workspace_id or h.user_id != p.user_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Habit not found")
    return h


@router.get("")
async def list_habits(db: Db, p: Me) -> dict[str, Any]:
    now = today()
    habits = (
        (
            await db.execute(
                select(Habit)
                .where(
                    Habit.workspace_id == p.workspace_id,
                    Habit.user_id == p.user_id,
                    Habit.archived_at.is_(None),
                )
                .order_by(Habit.created_at)
            )
        )
        .scalars()
        .all()
    )
    ids = [h.id for h in habits]
    days: dict[uuid.UUID, set[date]] = defaultdict(set)
    if ids:
        for hid, d in await db.execute(
            select(HabitCheck.habit_id, HabitCheck.day).where(HabitCheck.habit_id.in_(ids))
        ):
            days[hid].add(d)
    since = now - timedelta(days=WEEKS * 7 - 1)
    per_day: dict[str, int] = defaultdict(int)
    out = []
    for h in habits:
        mine = days[h.id]
        current, best = _streaks(mine, now)
        week_start = now - timedelta(days=now.weekday())
        for d in mine:
            if d >= since:
                per_day[d.isoformat()] += 1
        out.append(
            {
                "id": str(h.id),
                "name": h.name,
                "color": h.color,
                "done_today": now in mine,
                "streak": current,
                "best": best,
                "this_week": sum(1 for d in mine if d >= week_start),
                "recent": sorted(
                    d.isoformat() for d in mine if d >= now - timedelta(days=BACKFILL)
                ),
                "total": len(mine),
            }
        )
    return {
        "today": now.isoformat(),
        "habits": out,
        "heatmap": {"from": since.isoformat(), "days": dict(per_day), "habits": len(habits)},
    }


class HabitIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    color: str = Field(default="primary", pattern=COLOR)


class HabitPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    color: str | None = Field(default=None, pattern=COLOR)
    archived: bool | None = None


@router.post("", status_code=status.HTTP_201_CREATED)
async def add_habit(payload: HabitIn, db: Db, p: Me) -> dict[str, str]:
    name = " ".join(payload.name.split())
    if not name:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Give the habit a name")
    count = len(
        (
            await db.execute(
                select(Habit.id).where(
                    Habit.workspace_id == p.workspace_id,
                    Habit.user_id == p.user_id,
                    Habit.archived_at.is_(None),
                )
            )
        ).all()
    )
    if count >= MAX_HABITS:
        raise HTTPException(status.HTTP_409_CONFLICT, f"Keep it to {MAX_HABITS} habits")
    h = Habit(
        workspace_id=p.workspace_id,
        created_by=p.user_id,
        user_id=p.user_id,
        name=name,
        color=payload.color,
    )
    db.add(h)
    await db.flush()
    return {"id": str(h.id)}


@router.patch("/{habit_id}")
async def change_habit(habit_id: uuid.UUID, payload: HabitPatch, db: Db, p: Me) -> dict[str, str]:
    h = await _mine(db, p, habit_id)
    if payload.name is not None:
        h.name = " ".join(payload.name.split()) or h.name
    if payload.color is not None:
        h.color = payload.color
    if payload.archived is not None:
        h.archived_at = datetime.now(UTC) if payload.archived else None
    await db.flush()
    return {"id": str(h.id)}


@router.delete("/{habit_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_habit(habit_id: uuid.UUID, db: Db, p: Me) -> None:
    await db.delete(await _mine(db, p, habit_id))


def _day_ok(day: date) -> None:
    now = today()
    if day > now or day < now - timedelta(days=BACKFILL):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, f"Mark today or up to {BACKFILL} days back"
        )


@router.post("/{habit_id}/days/{day}", status_code=status.HTTP_204_NO_CONTENT)
async def mark_day(habit_id: uuid.UUID, day: date, db: Db, p: Me) -> None:
    h = await _mine(db, p, habit_id)
    _day_ok(day)
    await db.execute(
        insert(HabitCheck).values(id=uuid.uuid4(), habit_id=h.id, day=day).on_conflict_do_nothing()
    )


@router.delete("/{habit_id}/days/{day}", status_code=status.HTTP_204_NO_CONTENT)
async def unmark_day(habit_id: uuid.UUID, day: date, db: Db, p: Me) -> None:
    h = await _mine(db, p, habit_id)
    _day_ok(day)
    await db.execute(delete(HabitCheck).where(HabitCheck.habit_id == h.id, HabitCheck.day == day))


__all__ = ["router"]
