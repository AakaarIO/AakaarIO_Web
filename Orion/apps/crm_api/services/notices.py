"""What tasks and meetings tell people (services/notify.py sends it).

Tasks
    assigned      the new assignee
    changed       the assignee, when its title, details, due date or priority change
    submitted     whoever manages the assignee: it's waiting for their review
    completed     the assignee, whoever created it, and the assignee's managers
    reopened      the assignee
    overdue       the assignee and their managers, once per due date (worker, daily)
Meetings
    invited       ORION people on the invite list
    changed       the same people, when the time, title, place or link changes
    cancelled     everyone invited (and anyone taken off the list)
    reminder      15 minutes before (worker), once per start time

The person who made the change is never told about it.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.calendar_event import CalendarEvent
from apps.crm_api.models.task import Task, TaskStatus
from apps.crm_api.services import notify as nt
from apps.crm_api.services.work import today
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.notifications.ics import meeting_ics
from shared.timezones import abbreviation, zone

PRIORITY = {"low": "Low", "medium": "Medium", "high": "High", "urgent": "Urgent"}
REMIND_BEFORE = timedelta(minutes=15)


async def _name(db: AsyncSession, user_id: uuid.UUID | None) -> str:
    if user_id is None:
        return "Nobody"
    u = await db.get(User, user_id)
    return (u.full_name or u.email) if u else "Former member"


def _due(d: date | None) -> str:
    return f"{d:%a, %d %b %Y}" if d else "No due date"


async def _task_facts(db: AsyncSession, t: Task) -> list[tuple[str, str]]:
    facts = [
        ("Task", t.title),
        ("Assigned to", await _name(db, t.assigned_to)),
        ("Due", _due(t.due_date)),
        ("Priority", PRIORITY.get(t.priority, t.priority.title())),
    ]
    if t.description:
        facts.append(("Details", t.description[:280]))
    return facts


def _task_link(t: Task) -> str:
    return f"/tasks?task={t.id}"


async def task_changed(
    db: AsyncSession,
    t: Task,
    *,
    actor: uuid.UUID,
    created: bool = False,
    changed: set[str] | frozenset[str] = frozenset(),
    old_assignee: uuid.UUID | None = None,
    stage_from: str | None = None,
) -> None:
    ws = t.workspace_id
    by = await _name(db, actor)
    facts = await _task_facts(db, t)
    common: dict[str, Any] = {
        "workspace_id": ws,
        "facts": facts,
        "link": _task_link(t),
        "entity_id": t.id,
        "actor": actor,
    }
    newly_assigned = t.assigned_to and (created or ("assigned_to" in changed))
    if newly_assigned:
        await nt.notify(
            db,
            users=[t.assigned_to],
            category="task",
            event="task.assigned",
            title=f"New task: {t.title}",
            body=f"{by} assigned this task to you.",
            **common,
        )
    if "assigned_to" in changed and old_assignee and old_assignee != t.assigned_to:
        await nt.notify(
            db,
            users=[old_assignee],
            category="task",
            event="task.unassigned",
            title=f"Task moved off your list: {t.title}",
            body=f"{by} gave it to {await _name(db, t.assigned_to)}.",
            **common,
        )
    details = {"title", "description", "due_date", "priority"} & set(changed)
    if details and not newly_assigned and t.assigned_to:
        what = ", ".join(
            {
                "title": "title",
                "description": "details",
                "due_date": "due date",
                "priority": "priority",
            }[k]
            for k in sorted(details)
        )
        await nt.notify(
            db,
            users=[t.assigned_to],
            category="task",
            event="task.updated",
            title=f"Task updated: {t.title}",
            body=f"{by} changed the {what}.",
            **common,
        )
    if stage_from is None or stage_from == t.stage:
        return
    managers = await nt.managers_of(db, ws, t.assigned_to) if t.assigned_to else set()
    doer = await _name(db, t.assigned_to)
    if t.stage == "review":
        await nt.notify(
            db,
            users=managers,
            category="team",
            event="task.submitted",
            title=f"{doer} finished a task for review",
            body=f"“{t.title}” is waiting for your approval.",
            **common,
        )
    elif t.stage == "done":
        await nt.notify(
            db,
            users=[t.assigned_to, t.created_by],
            category="task",
            event="task.completed",
            title=f"Task completed: {t.title}",
            body=f"{by} marked it done.",
            **common,
        )
        await nt.notify(
            db,
            users=managers - {t.created_by},
            category="team",
            event="task.completed",
            title=f"{doer} completed a task",
            body=f"“{t.title}” is done.",
            **common,
        )
    elif stage_from in ("review", "done"):
        await nt.notify(
            db,
            users=[t.assigned_to],
            category="task",
            event="task.reopened",
            title=f"Task sent back: {t.title}",
            body=f"{by} moved it back to {t.stage.replace('_', ' ')}.",
            **common,
        )


async def overdue_tasks(db: AsyncSession) -> int:
    """Each open task past its due date: once per due date, to the assignee and managers."""
    rows = (
        (
            await db.execute(
                select(Task)
                .where(
                    Task.status == TaskStatus.OPEN,
                    Task.stage.not_in(("review", "done")),  # waiting for approval isn't late
                    Task.due_date.is_not(None),
                    Task.due_date < today(),
                    Task.assigned_to.is_not(None),
                    Task.due_date >= today() - timedelta(days=30),
                )
                .limit(2000)
            )
        )
        .scalars()
        .all()
    )
    sent = 0
    for t in rows:
        assert t.due_date is not None and t.assigned_to is not None
        late = (today() - t.due_date).days
        key = f"task:{t.id}:overdue:{t.due_date.isoformat()}"
        facts = [*await _task_facts(db, t), ("Days late", str(late))]
        common: dict[str, Any] = {
            "workspace_id": t.workspace_id,
            "facts": facts,
            "link": _task_link(t),
            "entity_id": t.id,
            "dedupe_key": key,
        }
        sent += await nt.notify(
            db,
            users=[t.assigned_to],
            category="task",
            event="task.overdue",
            title=f"Overdue: {t.title}",
            body=f"This was due {_due(t.due_date)}. Finish it or agree a new date.",
            **common,
        )
        sent += await nt.notify(
            db,
            users=await nt.managers_of(db, t.workspace_id, t.assigned_to),
            category="team",
            event="task.overdue",
            title=f"{await _name(db, t.assigned_to)} has an overdue task",
            body=f"“{t.title}” was due {_due(t.due_date)}.",
            **common,
        )
    return sent


# ── meetings ──────────────────────────────────────────────────────────────
@dataclass(frozen=True, slots=True)
class MeetingSnapshot:
    title: str
    start_at: datetime
    end_at: datetime
    location: str | None
    meet_url: str | None
    invitees: frozenset[str]


def snapshot(e: CalendarEvent) -> MeetingSnapshot:
    return MeetingSnapshot(
        e.title,
        e.start_at,
        e.end_at,
        e.location,
        e.meet_url,
        frozenset(str(i).lower() for i in (e.invitees or [])),
    )


def _span(start: datetime, end: datetime, tz: ZoneInfo | None = None) -> str:
    """The meeting's time in the reader's zone, e.g. "... to 11:00 AM EST"."""
    tz = tz or zone()
    s, f = start.astimezone(tz), end.astimezone(tz)
    tail = f"{f:%I:%M %p}" if s.date() == f.date() else f"{f:%d %b, %I:%M %p}"
    return f"{s:%a, %d %b %Y, %I:%M %p} to {tail} {abbreviation(start, tz)}"


async def _people(db: AsyncSession, ws: uuid.UUID, emails: set[str]) -> set[uuid.UUID]:
    if not emails:
        return set()
    rows = await db.execute(
        select(User.id).where(
            User.workspace_id == ws,
            User.is_active.is_(True),
            func.lower(User.email).in_(emails),
        )
    )
    return set(rows.scalars())


async def _by_zone(
    db: AsyncSession, ws: uuid.UUID, users: set[uuid.UUID]
) -> dict[ZoneInfo, set[uuid.UUID]]:
    """Recipients grouped by the zone their times should be shown in."""
    if not users:
        return {}
    fallback = await db.scalar(select(Workspace.timezone).where(Workspace.id == ws))
    rows = await db.execute(
        select(User.id, User.timezone).where(User.workspace_id == ws, User.id.in_(users))
    )
    groups: dict[ZoneInfo, set[uuid.UUID]] = {}
    found: set[uuid.UUID] = set()
    for uid, tz in rows.all():
        groups.setdefault(zone(tz, fallback), set()).add(uid)
        found.add(uid)
    if users - found:
        groups.setdefault(zone(fallback), set()).update(users - found)
    return groups


async def _notify_zoned(
    db: AsyncSession,
    ws: uuid.UUID,
    users: set[uuid.UUID],
    *,
    facts: Any,
    body: Any,
    **kw: Any,
) -> int:
    """One notice per time zone, so everyone reads times in their own zone.
    `facts` and `body` are callables taking the zone (or plain values)."""
    sent = 0
    for tz, group in (await _by_zone(db, ws, users)).items():
        sent += await nt.notify(
            db,
            users=group,
            facts=facts(tz) if callable(facts) else facts,
            body=body(tz) if callable(body) else body,
            **kw,
        )
    return sent


def _count(n: int, noun: str) -> str:
    return f"{n} {noun}" if n == 1 else f"{n} {noun}s"


def _dates(days: Sequence[datetime], tz: ZoneInfo, shown: int = 12) -> str:
    """The dates in the reader's zone: "Tue 06 Jan, Wed 07 Jan and 3 more"."""
    names = [f"{d.astimezone(tz):%a %d %b}" for d in days[:shown]]
    rest = len(days) - shown
    return ", ".join(names) + (f" and {rest} more" if rest > 0 else "")


def _meeting_facts(
    s: MeetingSnapshot, organiser: str, tz: ZoneInfo | None = None
) -> list[tuple[str, str]]:
    facts = [
        ("Meeting", s.title),
        ("When", _span(s.start_at, s.end_at, tz)),
        ("Organiser", organiser),
    ]
    if s.location:
        facts.append(("Where", s.location))
    if s.meet_url:
        facts.append(("Join", s.meet_url))
    return facts


async def meeting_changed(
    db: AsyncSession,
    ws: uuid.UUID,
    *,
    actor: uuid.UUID,
    event_id: uuid.UUID,
    before: MeetingSnapshot | None,
    after: MeetingSnapshot | None,
    link: str | None = None,
    repeats: Sequence[datetime] = (),
) -> None:
    """Call with before=None for a new meeting, after=None for a cancelled one.

    `repeats` are the later dates of a repeating meeting made (or cancelled)
    together with this one: one email lists them, instead of one per date.

    Every email carries a calendar invite (or cancellation) with one stable
    UID per meeting, so it lands in, moves or leaves the reader's own calendar.
    """
    by = await _name(db, actor)
    organiser = await db.get(User, actor)
    organiser_email = organiser.email if organiser else None

    def invite(s: MeetingSnapshot, method: str) -> tuple[str, str]:
        return method, meeting_ics(
            event_id=event_id,
            method=method,
            title=s.title,
            start_at=s.start_at,
            end_at=s.end_at,
            organiser_name=by,
            organiser_email=organiser_email,
            attendees=s.invitees,
            location=s.location,
            join_url=s.meet_url,
        )

    common: dict[str, Any] = {
        "workspace_id": ws,
        # The calendar opens on this meeting, with its Join button ready.
        "link": link or f"/calendar?event={event_id}",
        "entity_id": event_id,
        "actor": actor,
        "category": "meeting",
    }
    now = datetime.now(UTC)
    later = sorted(r for r in repeats if r > now)
    if after is None:
        if before is None or (before.start_at < now and not later):
            return

        def gone(tz: ZoneInfo) -> list[tuple[str, str]]:
            facts = _meeting_facts(before, by, tz)
            if later:
                facts.append(("Also cancelled", _dates(later, tz)))
            return facts

        await _notify_zoned(
            db,
            ws,
            await _people(db, ws, set(before.invitees)),
            event="meeting.cancelled",
            title=f"Cancelled: {before.title}",
            body=(
                f"{by} cancelled this meeting and {_count(len(later), 'later date')}."
                if later
                else f"{by} cancelled this meeting."
            ),
            facts=gone,
            calendar=invite(before, "CANCEL"),
            **common,
        )
        return
    if after.end_at < now and not later:
        return

    def facts(tz: ZoneInfo) -> list[tuple[str, str]]:
        out = _meeting_facts(after, by, tz)
        if later:
            out.insert(2, ("Repeats", _dates(later, tz)))
        return out

    old = set(before.invitees) if before else set()
    added = await _people(db, ws, set(after.invitees) - old)
    await _notify_zoned(
        db,
        ws,
        added,
        event="meeting.invited",
        title=f"Invitation: {after.title}",
        body=(
            f"{by} invited you to a repeating meeting: {_count(len(later) + 1, 'date')}."
            if later
            else f"{by} invited you to a meeting."
        ),
        facts=facts,
        calendar=invite(after, "REQUEST"),
        **common,
    )
    if before is None:
        # The organiser's own copy: confirmation, and the meeting in their calendar.
        invited = len(added - {actor})
        who = "person was" if invited == 1 else "people were"
        await _notify_zoned(
            db,
            ws,
            {actor},
            event="meeting.scheduled",
            title=f"Scheduled: {after.title}",
            body=(
                f"Your meeting is booked. {invited} {who} invited by email and in ORION."
                if invited
                else "Your meeting is booked."
            ),
            facts=facts,
            calendar=invite(after, "REQUEST"),
            **{**common, "actor": None},
        )
        return
    removed = await _people(db, ws, old - set(after.invitees))
    await _notify_zoned(
        db,
        ws,
        removed,
        event="meeting.cancelled",
        title=f"Removed from: {before.title}",
        body=f"{by} took you off this meeting.",
        facts=lambda tz: _meeting_facts(before, by, tz),
        calendar=invite(before, "CANCEL"),
        **common,
    )
    moved = (before.start_at, before.end_at) != (after.start_at, after.end_at)
    edited = (before.title, before.location, before.meet_url) != (
        after.title,
        after.location,
        after.meet_url,
    )
    if moved or edited:
        stay = await _people(db, ws, set(after.invitees) & old)

        def body(tz: ZoneInfo) -> str:
            if moved:
                return f"{by} moved it. It was {_span(before.start_at, before.end_at, tz)}."
            return f"{by} changed the details."

        await _notify_zoned(
            db,
            ws,
            stay,
            event="meeting.rescheduled" if moved else "meeting.updated",
            title=f"{'Rescheduled' if moved else 'Updated'}: {after.title}",
            body=body,
            facts=facts,
            calendar=invite(after, "REQUEST"),
            **common,
        )


async def meeting_reminders(db: AsyncSession) -> int:
    """Meetings starting within 15 minutes: one reminder per person per start time."""
    now = datetime.now(UTC)
    rows = (
        (
            await db.execute(
                select(CalendarEvent)
                .where(
                    CalendarEvent.start_at > now,
                    CalendarEvent.start_at <= now + REMIND_BEFORE,
                )
                .limit(500)
            )
        )
        .scalars()
        .all()
    )
    sent = 0
    for e in rows:
        s = snapshot(e)
        people = await _people(db, e.workspace_id, set(s.invitees))
        if e.created_by:
            people.add(e.created_by)
        minutes = max(1, round((e.start_at - now).total_seconds() / 60))
        organiser = await _name(db, e.created_by)
        sent += await _notify_zoned(
            db,
            e.workspace_id,
            people,
            workspace_id=e.workspace_id,
            category="meeting",
            event="meeting.reminder",
            title=f"In {minutes} min: {e.title}",
            body="Your meeting is about to start."
            + (" Join with the link below." if e.meet_url else ""),
            facts=lambda tz, s=s, organiser=organiser: _meeting_facts(s, organiser, tz),
            link=f"/calendar?event={e.id}",
            entity_id=e.id,
            dedupe_key=f"meeting:{e.id}:remind:{e.start_at.isoformat()}",
        )
    return sent


__all__ = [
    "MeetingSnapshot",
    "meeting_changed",
    "meeting_reminders",
    "overdue_tasks",
    "snapshot",
    "task_changed",
]
