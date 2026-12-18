"""Who joined which meeting, through ORION's Join button, and for how long.

One row per person per meeting (`meeting_attendance`) holds the summary; every
join and leave is also kept as its own line (`meeting_attendance_log`). The
meeting's title and times are copied onto the row, so the history survives the
meeting being deleted from the calendar.

Presence: the ORION tab that joined sends a heartbeat every 30 seconds. Someone
whose heartbeat stops for 90 seconds counts as having left at their last one.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class MeetingAttendance(WorkspaceEntity):
    __tablename__ = "meeting_attendance"
    __table_args__ = (
        UniqueConstraint("event_id", "user_id", name="uq_meeting_attendance_event_user"),
        Index("ix_meeting_attendance_user_start", "user_id", "start_at"),
    )

    event_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("calendar_events.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    start_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    end_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    first_joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    #: Set when they left (Leave, closing ORION, or silence). None while they're in.
    left_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    join_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default="1")
    seconds: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")


class MeetingAttendanceLog(WorkspaceEntity):
    __tablename__ = "meeting_attendance_log"
    __table_args__ = (CheckConstraint("kind IN ('join', 'leave', 'timeout')", name="kind"),)

    event_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("calendar_events.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    attendance_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("meeting_attendance.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    kind: Mapped[str] = mapped_column(String(8), nullable=False)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


__all__ = ["MeetingAttendance", "MeetingAttendanceLog"]
