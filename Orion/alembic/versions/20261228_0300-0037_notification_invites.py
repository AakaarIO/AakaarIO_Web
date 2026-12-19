"""Meeting notices carry a calendar invite (.ics) built when they are queued.

Revision ID: 0037_notification_invites
Revises: 0036_deal_details
Create Date: 2026-12-28
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0037_notification_invites"
down_revision: str | None = "0036_deal_details"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("notifications", sa.Column("calendar_method", sa.String(length=8), nullable=True))
    op.add_column("notifications", sa.Column("calendar_ics", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("notifications", "calendar_ics")
    op.drop_column("notifications", "calendar_method")
