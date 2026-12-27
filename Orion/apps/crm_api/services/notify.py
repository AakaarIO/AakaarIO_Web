"""Notifications: in ORION and by email, for tasks, leave, meetings and attendance.

    notify(...)        write notifications in the caller's transaction (outbox)
    managers_of(...)   who manages a person: their manager and their team leads
    deliver_due()      send waiting emails; the worker runs it every 20 seconds
    deliver_soon()     the same, right after a request, without waiting for it

Delivery is at-least-once with a lease: a claimed email is hidden for a few
minutes, so a crash mid-send is retried instead of lost. Failures wait 1, 5,
15 and 60 minutes between tries; refused addresses aren't retried. Every
attempt is kept on the row, which is the delivery log Admins see.
"""

from __future__ import annotations

import asyncio
import dataclasses
import logging
import uuid
from collections.abc import Iterable
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.calendar_event import CalendarEvent
from apps.crm_api.models.people_ops import Notification, NotificationPreference
from apps.crm_api.models.team import TeamMember
from apps.crm_api.services import meeting_links
from shared.config.settings import get_settings
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.db.session import get_sessionmaker
from shared.notifications import templates
from shared.notifications.account_mail import app_base
from shared.notifications.email import MailRefused, email_ready, send
from shared.notifications.ics import retarget

log = logging.getLogger(__name__)

MAX_ATTEMPTS = 5
BACKOFF = (timedelta(minutes=1), timedelta(minutes=5), timedelta(minutes=15), timedelta(hours=1))
LEASE = timedelta(minutes=5)
BATCH = 50

LABEL = {
    "task": "Tasks",
    "leave": "Leave",
    "meeting": "Meetings",
    "attendance": "Attendance",
    "team": "Your team",
    "automation": "Automations",
}


def web_base() -> str:
    url = get_settings().orion_web_url
    return url.rstrip("/") if url else app_base(None)


async def managers_of(
    db: AsyncSession, workspace_id: uuid.UUID, user_id: uuid.UUID
) -> set[uuid.UUID]:
    """The person's manager plus the leads of every team they're on (not themselves)."""
    person = await db.get(User, user_id)
    if person is None:
        return set()
    out: set[uuid.UUID] = {person.manager_id} if person.manager_id else set()
    teams = select(TeamMember.team_id).where(
        TeamMember.workspace_id == workspace_id, TeamMember.user_id == user_id
    )
    leads = await db.execute(
        select(TeamMember.user_id).where(
            TeamMember.workspace_id == workspace_id,
            TeamMember.role == "lead",
            TeamMember.team_id.in_(teams),
        )
    )
    out |= set(leads.scalars())
    out.discard(user_id)
    if not out:
        return out
    active = await db.execute(
        select(User.id).where(User.id.in_(out), User.workspace_id == workspace_id, User.is_active)
    )
    return set(active.scalars())


async def notify(
    db: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    users: Iterable[uuid.UUID | None],
    category: str,
    event: str,
    title: str,
    body: str = "",
    facts: list[tuple[str, str]] | None = None,
    link: str | None = None,
    entity_id: uuid.UUID | None = None,
    dedupe_key: str | None = None,
    actor: uuid.UUID | None = None,
    calendar: tuple[str, str] | None = None,
) -> int:
    """Queue one notification per person. The person who acted isn't told
    about their own action. Returns how many were queued (duplicates skipped)."""
    wanted = {u for u in users if u is not None and u != actor}
    if not wanted:
        return 0
    people: set[uuid.UUID] = set(
        (
            await db.execute(
                select(User.id).where(
                    User.id.in_(wanted), User.workspace_id == workspace_id, User.is_active
                )
            )
        ).scalars()
    )
    if not people:
        return 0
    off = set(
        (
            await db.execute(
                select(NotificationPreference.user_id).where(
                    NotificationPreference.user_id.in_(people),
                    NotificationPreference.category == category,
                    NotificationPreference.email.is_(False),
                )
            )
        ).scalars()
    )
    now = datetime.now(UTC)  # the row's own moment: the inbox keeps true order
    rows = [
        {
            "created_at": now,
            "updated_at": now,
            "workspace_id": workspace_id,
            "created_by": actor,
            "user_id": uid,
            "category": category,
            "event": event,
            "title": title[:200],
            "body": body,
            "facts": [[k, v] for k, v in (facts or [])],
            "link": link,
            "entity_id": entity_id,
            "dedupe_key": dedupe_key,
            "email_status": "skipped" if uid in off else "pending",
            "last_error": "Email turned off for this kind" if uid in off else None,
            "calendar_method": calendar[0] if calendar else None,
            "calendar_ics": calendar[1] if calendar else None,
        }
        for uid in sorted(people)
    ]
    stmt = (
        insert(Notification)
        .values(rows)
        .on_conflict_do_nothing(constraint="uq_notifications_user_dedupe")
    )
    result = await db.execute(stmt.returning(Notification.id))
    return len(result.all())


# ── delivery ──────────────────────────────────────────────────────────────
def render(
    n: Notification, *, name: str, workspace: str, join_url: str | None = None
) -> templates.Email:
    """`join_url`: this person's own tracked Join link, for a meeting email."""
    url = f"{web_base()}{n.link or '/notifications'}"
    facts = [(str(k), str(v)) for k, v in (n.facts or [])]
    meet = next((v for k, v in facts if k == "Join"), None)
    if join_url and meet:
        # every place the call's own link shows (Join, and Where when it is the link)
        facts = [(k, join_url if k == "Join" or v == meet else v) for k, v in facts]
    email = templates.activity(
        name=name,
        eyebrow=LABEL.get(n.category, "ORION"),
        title=n.title,
        body=n.body,
        facts=facts,
        url=url,
        workspace=workspace,
        reason=f"{LABEL.get(n.category, 'ORION').lower()} updates",
        settings_url=f"{web_base()}/settings?tab=notifications",
    )
    if n.calendar_method and n.calendar_ics:
        ics = n.calendar_ics
        if join_url and meet and n.calendar_method == "REQUEST":
            ics = retarget(ics, meet, join_url)  # the calendar's link counts the join too
        return dataclasses.replace(email, calendar=(n.calendar_method, ics))
    return email


async def _join_url_for(db: AsyncSession, n: Notification) -> str | None:
    """The recipient's tracked Join link for a meeting they're still invited to."""
    if n.category != "meeting" or n.entity_id is None or n.event == "meeting.cancelled":
        return None
    e = await db.get(CalendarEvent, n.entity_id)
    if e is None or not e.meet_url or e.workspace_id != n.workspace_id:
        return None
    return meeting_links.join_url(
        web_base(), event_id=e.id, user_id=n.user_id, workspace_id=n.workspace_id, end_at=e.end_at
    )


async def _claim(db: AsyncSession, workspace_id: uuid.UUID | None = None) -> Notification | None:
    now = datetime.now(UTC)
    q = (
        select(Notification)
        .where(
            Notification.email_status == "pending",
            or_(Notification.next_attempt_at.is_(None), Notification.next_attempt_at <= now),
        )
        .order_by(Notification.created_at)
        .limit(1)
        .with_for_update(skip_locked=True)
    )
    if workspace_id is not None:
        q = q.where(Notification.workspace_id == workspace_id)
    n = (await db.execute(q)).scalar_one_or_none()
    if n is None:
        return None
    n.attempts += 1
    n.next_attempt_at = now + LEASE
    await db.commit()
    return n


async def _send_one(db: AsyncSession, n: Notification) -> bool:
    person = await db.get(User, n.user_id)
    ws = await db.get(Workspace, n.workspace_id)
    values: dict[str, Any]
    if person is None or not person.is_active:
        values = {"email_status": "skipped", "last_error": "Person no longer active"}
    elif not email_ready():
        values = _retry(n, "Email isn't set up on this server")
    else:
        message = render(
            n,
            name=person.full_name or person.email,
            workspace=ws.name if ws else "",
            join_url=await _join_url_for(db, n),
        )
        try:
            await asyncio.to_thread(send, person.email, message)
            values = {"email_status": "sent", "sent_at": datetime.now(UTC), "last_error": None}
        except MailRefused as exc:
            values = {"email_status": "failed", "last_error": str(exc)[:300]}
        except Exception as exc:  # the next attempt may work
            values = _retry(n, f"{type(exc).__name__}: {exc}"[:300])
    await db.execute(update(Notification).where(Notification.id == n.id).values(**values))
    await db.commit()
    return values.get("email_status") == "sent"


def _retry(n: Notification, error: str) -> dict[str, Any]:
    if n.attempts >= MAX_ATTEMPTS:
        return {"email_status": "failed", "last_error": error}
    wait = BACKOFF[min(n.attempts, len(BACKOFF)) - 1]
    return {
        "email_status": "pending",
        "next_attempt_at": datetime.now(UTC) + wait,
        "last_error": error,
    }


async def deliver_one(db: AsyncSession, workspace_id: uuid.UUID | None = None) -> bool | None:
    """Claim and send one waiting email on `db`. None when nothing is waiting."""
    n = await _claim(db, workspace_id)
    if n is None:
        return None
    return await _send_one(db, n)


async def deliver_due(limit: int = BATCH) -> int:
    """Send what's waiting, one short transaction each. Returns emails sent."""
    sent = 0
    for _ in range(limit):
        async with get_sessionmaker()() as db:
            done = await deliver_one(db)
        if done is None:
            break
        sent += done
    return sent


async def deliver_soon() -> None:
    """After a response: send now instead of waiting for the worker. Never raises."""
    try:
        await deliver_due(limit=20)
    except Exception:
        log.exception("sending notifications failed; the worker will retry")


__all__ = [
    "deliver_due",
    "deliver_one",
    "deliver_soon",
    "managers_of",
    "notify",
    "render",
    "web_base",
]
