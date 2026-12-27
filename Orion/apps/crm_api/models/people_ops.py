"""Leave, attendance and the notifications they (and tasks and meetings) send.

Notification is an outbox: a row is written in the same transaction as the
action that caused it, so an email is never lost to a crash and never sent
for an action that was rolled back. The worker sends what is due and retries
failures with a growing wait (services/notify.py).
"""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity

LEAVE_KINDS = ("casual", "sick", "earned", "unpaid", "other")
LEAVE_STATES = ("pending", "approved", "rejected", "cancelled")
CATEGORIES = ("task", "leave", "meeting", "attendance", "team", "automation")
EMAIL_STATES = ("pending", "sent", "failed", "skipped")


def _user_fk(ondelete: str = "CASCADE", nullable: bool = False) -> Any:
    return mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("users.id", ondelete=ondelete),
        nullable=nullable,
        index=True,
    )


class LeaveRequest(WorkspaceEntity):
    __tablename__ = "leave_requests"
    __table_args__ = (
        CheckConstraint(f"kind IN {LEAVE_KINDS}", name="kind"),
        CheckConstraint(f"status IN {LEAVE_STATES}", name="status"),
        CheckConstraint("ends_on >= starts_on", name="dates"),
    )

    user_id: Mapped[uuid.UUID] = _user_fk()
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    starts_on: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    ends_on: Mapped[date] = mapped_column(Date, nullable=False)
    half_day: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="pending")
    decided_by: Mapped[uuid.UUID | None] = _user_fk("SET NULL", nullable=True)
    # Who the person sent it to for a decision, when they chose someone.
    approver_id: Mapped[uuid.UUID | None] = _user_fk("SET NULL", nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    decision_note: Mapped[str | None] = mapped_column(Text, nullable=True)


class AttendanceRecord(WorkspaceEntity):
    """One working day for one person: when and where they punched in and out."""

    __tablename__ = "attendance_records"
    __table_args__ = (UniqueConstraint("user_id", "day", name="uq_attendance_records_user_day"),)

    user_id: Mapped[uuid.UUID] = _user_fk()
    day: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    in_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    in_lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    in_lng: Mapped[float | None] = mapped_column(Float, nullable=True)
    in_accuracy: Mapped[float | None] = mapped_column(Float, nullable=True)
    in_place: Mapped[str | None] = mapped_column(String(200), nullable=True)
    out_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    out_lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    out_lng: Mapped[float | None] = mapped_column(Float, nullable=True)
    out_accuracy: Mapped[float | None] = mapped_column(Float, nullable=True)
    out_place: Mapped[str | None] = mapped_column(String(200), nullable=True)


class Notification(WorkspaceEntity):
    """One message to one person: shown in ORION, and emailed if they want it."""

    __tablename__ = "notifications"
    __table_args__ = (
        CheckConstraint(f"category IN {CATEGORIES}", name="category"),
        CheckConstraint(f"email_status IN {EMAIL_STATES}", name="email_status"),
        # A reminder or overdue notice goes out once, however often the check runs.
        UniqueConstraint("user_id", "dedupe_key", name="uq_notifications_user_dedupe"),
        Index("ix_notifications_due", "email_status", "next_attempt_at"),
        Index("ix_notifications_inbox", "user_id", "created_at"),
    )

    user_id: Mapped[uuid.UUID] = _user_fk()
    category: Mapped[str] = mapped_column(String(16), nullable=False)
    event: Mapped[str] = mapped_column(String(40), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    facts: Mapped[list[Any]] = mapped_column(JSONB, nullable=False, server_default="[]")
    link: Mapped[str | None] = mapped_column(String(300), nullable=True)
    entity_id: Mapped[uuid.UUID | None] = mapped_column(PGUUID(as_uuid=True), nullable=True)
    dedupe_key: Mapped[str | None] = mapped_column(String(120), nullable=True)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    email_status: Mapped[str] = mapped_column(String(10), nullable=False, server_default="pending")
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    next_attempt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_error: Mapped[str | None] = mapped_column(String(300), nullable=True)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # A meeting notice's calendar invite (REQUEST or CANCEL plus the iCalendar
    # text), built when it is queued: a cancelled meeting is gone by send time.
    calendar_method: Mapped[str | None] = mapped_column(String(8), nullable=True)
    calendar_ics: Mapped[str | None] = mapped_column(Text, nullable=True)


class NotificationPreference(WorkspaceEntity):
    """Email on or off for one kind of notification. No row means on."""

    __tablename__ = "notification_preferences"
    __table_args__ = (
        CheckConstraint(f"category IN {CATEGORIES}", name="category"),
        UniqueConstraint("user_id", "category", name="uq_notification_preferences_user_category"),
    )

    user_id: Mapped[uuid.UUID] = _user_fk()
    category: Mapped[str] = mapped_column(String(16), nullable=False)
    email: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")


__all__ = [
    "CATEGORIES",
    "LEAVE_KINDS",
    "AttendanceRecord",
    "LeaveRequest",
    "Notification",
    "NotificationPreference",
]
