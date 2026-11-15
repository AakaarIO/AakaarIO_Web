"""CalendarEvent — a meeting, call or block on the workspace calendar.

When the workspace has Google Calendar connected and the event asks for a
Meet link, the event is mirrored to that Google calendar: Google creates the
Meet room and emails the invitees. `google_event_id` ties the two together so
edits and deletes reach Google too.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class CalendarEvent(WorkspaceEntity):
    __tablename__ = "calendar_events"

    title: Mapped[str] = mapped_column(String(200), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False, server_default="meeting")
    account: Mapped[str | None] = mapped_column(String(200), nullable=True)
    location: Mapped[str | None] = mapped_column(String(300), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    start_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    end_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    invitees: Mapped[list[Any]] = mapped_column(JSONB, nullable=False, server_default="[]")

    meet_url: Mapped[str | None] = mapped_column(String(300), nullable=True)
    google_event_id: Mapped[str | None] = mapped_column(String(200), nullable=True)
    google_html_link: Mapped[str | None] = mapped_column(String(500), nullable=True)


__all__ = ["CalendarEvent"]
