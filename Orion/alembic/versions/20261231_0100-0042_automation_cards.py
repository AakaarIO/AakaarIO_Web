"""Automation results on the dashboard.

A "Post to dashboard" step saves a card here: a title and text from the run,
for people at or above an access level. The dashboard shows the newest card
of each automation.

Revision ID: 0042_automation_cards
Revises: 0041_meeting_series
Create Date: 2026-12-31
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0042_automation_cards"
down_revision: str | None = "0041_meeting_series"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)
T = "automation_cards"


def upgrade() -> None:
    op.create_table(
        T,
        sa.Column("id", UUID, server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("workspace_id", UUID, nullable=False),
        sa.Column("created_by", UUID, nullable=True),
        sa.Column("created_at", TS, server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", TS, server_default=sa.text("now()"), nullable=False),
        sa.Column("automation_id", sa.String(64), nullable=False),
        sa.Column("automation_name", sa.String(120), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("audience", sa.SmallInteger(), nullable=False),
        sa.Column("run_id", UUID, nullable=True),
        sa.PrimaryKeyConstraint("id", name=f"pk_{T}"),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            name=f"fk_{T}_workspace_id_workspaces",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name=f"fk_{T}_created_by_users", ondelete="SET NULL"
        ),
        sa.CheckConstraint("audience BETWEEN 1 AND 5", name=f"ck_{T}_audience"),
    )
    for column in ("workspace_id", "created_by"):
        op.create_index(f"ix_{T}_{column}", T, [column])
    op.create_index(f"ix_{T}_latest", T, ["workspace_id", "automation_id", "created_at"])


def downgrade() -> None:
    op.drop_index(f"ix_{T}_latest", table_name=T)
    for column in ("workspace_id", "created_by"):
        op.drop_index(f"ix_{T}_{column}", table_name=T)
    op.drop_table(T)
