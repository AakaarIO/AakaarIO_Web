"""CalendarEvent — a meeting, call or block on the workspace calendar.

When the workspace has Google Calendar connected and the event asks for a
Meet link, the event is mirrored to that Google calendar: Google creates the
Meet room and emails the invitees. `google_event_id` ties the two together so
edits and deletes reach Google too.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, String, Text, false
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class CalendarEvent(WorkspaceEntity):
    __tablename__ = "calendar_events"
    __table_args__ = (
        CheckConstraint(
            "video IS NULL OR video IN ('google_meet', 'zoom', 'link')",
            name="video",
        ),
    )

    title: Mapped[str] = mapped_column(String(200), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False, server_default="meeting")
    account: Mapped[str | None] = mapped_column(String(200), nullable=True)
    location: Mapped[str | None] = mapped_column(String(300), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    start_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    end_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    invitees: Mapped[list[Any]] = mapped_column(JSONB, nullable=False, server_default="[]")
    # Fills its whole day (start and end are midnights in the organiser's zone).
    all_day: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=false())
    # The dates of one repeating meeting share this; None for a one-off.
    series_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), nullable=True, index=True
    )

    meet_url: Mapped[str | None] = mapped_column(String(300), nullable=True)
    google_event_id: Mapped[str | None] = mapped_column(String(200), nullable=True)
    google_html_link: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # How people meet: "google_meet", "zoom" or "link" (pasted); None = in person.
    # `meet_url` is the join link for all three.
    video: Mapped[str | None] = mapped_column(String(16), nullable=True)
    zoom_meeting_id: Mapped[str | None] = mapped_column(String(32), nullable=True)

    # Set for a Sync-up meeting: only people with access to the room see it.
    room_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("sync_rooms.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )


__all__ = ["CalendarEvent"]
