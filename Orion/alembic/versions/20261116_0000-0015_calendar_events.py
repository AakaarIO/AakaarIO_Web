"""Calendar events, optionally mirrored to Google Calendar with a Meet link.

Revision ID: 0015_calendar_events
Revises: 0014_platform_workspace
Create Date: 2026-11-16
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0015_calendar_events"
down_revision: str | None = "0014_platform_workspace"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
T = "calendar_events"


def upgrade() -> None:
    op.create_table(
        T,
        sa.Column("id", UUID, server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("workspace_id", UUID, nullable=False),
        sa.Column("created_by", UUID, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("kind", sa.String(16), server_default="meeting", nullable=False),
        sa.Column("account", sa.String(200), nullable=True),
        sa.Column("location", sa.String(300), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("start_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("end_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("invitees", postgresql.JSONB(), server_default="[]", nullable=False),
        sa.Column("meet_url", sa.String(300), nullable=True),
        sa.Column("google_event_id", sa.String(200), nullable=True),
        sa.Column("google_html_link", sa.String(500), nullable=True),
        sa.PrimaryKeyConstraint("id", name=f"pk_{T}"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], name=f"fk_{T}_workspace_id_workspaces", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], name=f"fk_{T}_created_by_users", ondelete="SET NULL"),
    )
    op.create_index(f"ix_{T}_workspace_id", T, ["workspace_id"])
    op.create_index(f"ix_{T}_created_by", T, ["created_by"])
    op.create_index(f"ix_{T}_start_at", T, ["start_at"])


def downgrade() -> None:
    op.drop_table(T)
