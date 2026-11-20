"""How a meeting is held: Google Meet, Zoom or a pasted link.

Revision ID: 0017_meeting_video
Revises: 0016_teams_syncup
Create Date: 2026-11-21
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0017_meeting_video"
down_revision: str | None = "0016_teams_syncup"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("calendar_events", sa.Column("video", sa.String(16), nullable=True))
    op.add_column("calendar_events", sa.Column("zoom_meeting_id", sa.String(32), nullable=True))
    op.create_check_constraint(
        "ck_calendar_events_video",
        "calendar_events",
        "video IS NULL OR video IN ('google_meet', 'zoom', 'link')",
    )
    # meetings made before this kept their Meet link in meet_url
    op.execute("UPDATE calendar_events SET video = 'google_meet' WHERE meet_url IS NOT NULL")


def downgrade() -> None:
    op.drop_constraint("ck_calendar_events_video", "calendar_events", type_="check")
    op.drop_column("calendar_events", "zoom_meeting_id")
    op.drop_column("calendar_events", "video")
