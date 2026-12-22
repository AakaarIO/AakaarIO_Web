"""Repeating and all-day meetings.

A meeting can repeat: every day, on chosen weekdays, or on dates picked one by
one. Each date is its own calendar event (so one date can be moved or
cancelled alone); `series_id` ties the dates of one series together. `all_day`
marks an event that fills its whole day.

Revision ID: 0041_meeting_series
Revises: 0040_session_resources
Create Date: 2026-12-30
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0041_meeting_series"
down_revision: str | None = "0040_session_resources"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "calendar_events", sa.Column("series_id", postgresql.UUID(as_uuid=True), nullable=True)
    )
    op.add_column(
        "calendar_events",
        sa.Column("all_day", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_index(op.f("ix_calendar_events_series_id"), "calendar_events", ["series_id"])


def downgrade() -> None:
    op.drop_index(op.f("ix_calendar_events_series_id"), table_name="calendar_events")
    op.drop_column("calendar_events", "all_day")
    op.drop_column("calendar_events", "series_id")
