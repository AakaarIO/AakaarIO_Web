"""Automations that really run: what happened (events) and what was done (runs).

Revision ID: 0023_automation_runs
Revises: 0022_nova
Create Date: 2026-12-16
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0023_automation_runs"
down_revision: str | None = "0022_nova"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)
NOW = sa.text("now()")


def _entity(table: str, *columns: sa.Column, constraints: tuple = ()) -> None:
    """A tenant-owned table: id, workspace_id, created_by, timestamps (rule 2)."""
    op.create_table(
        table,
        sa.Column("id", UUID, server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("workspace_id", UUID, nullable=False),
        sa.Column("created_by", UUID, nullable=True),
        sa.Column("created_at", TS, server_default=NOW, nullable=False),
        sa.Column("updated_at", TS, server_default=NOW, nullable=False),
        *columns,
        sa.PrimaryKeyConstraint("id", name=f"pk_{table}"),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            name=f"fk_{table}_workspace_id_workspaces",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name=f"fk_{table}_created_by_users", ondelete="SET NULL"
        ),
        *constraints,
    )
    op.create_index(f"ix_{table}_workspace_id", table, ["workspace_id"])
    op.create_index(f"ix_{table}_created_by", table, ["created_by"])


def upgrade() -> None:
    # Trigger types of the workspace's active automations, so a record change costs
    # one cheap check when nothing is listening.
    op.add_column(
        "automation_stores",
        sa.Column("listening", postgresql.JSONB(), server_default="[]", nullable=False),
    )
    _entity(
        "automation_events",
        sa.Column("kind", sa.String(40), nullable=False),
        sa.Column("record_type", sa.String(16), nullable=False),
        sa.Column("record_id", UUID, nullable=False),
        sa.Column("depth", sa.SmallInteger(), server_default="0", nullable=False),
        sa.Column("caused_by", sa.String(64), nullable=True),
    )
    _entity(
        "automation_runs",
        sa.Column("automation_id", sa.String(64), nullable=False),
        sa.Column("mode", sa.String(8), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("record_type", sa.String(16), nullable=True),
        sa.Column("record_id", UUID, nullable=True),
        sa.Column("record_name", sa.String(300), server_default="", nullable=False),
        sa.Column("data", postgresql.JSONB(), server_default="{}", nullable=False),
        sa.Column("graph", postgresql.JSONB(), nullable=False),
        sa.Column("steps", postgresql.JSONB(), server_default="[]", nullable=False),
        sa.Column("next_node", sa.String(64), nullable=True),
        sa.Column("resume_at", TS, nullable=True),
        sa.Column("lease_until", TS, nullable=True),
        sa.Column("attempts", sa.SmallInteger(), server_default="0", nullable=False),
        sa.Column("depth", sa.SmallInteger(), server_default="0", nullable=False),
        sa.Column("slot", sa.String(40), nullable=True),
        sa.Column("error", sa.String(500), nullable=True),
        sa.Column("finished_at", TS, nullable=True),
        constraints=(
            sa.CheckConstraint("mode IN ('test', 'live')", name="ck_automation_runs_mode"),
            sa.CheckConstraint(
                "status IN ('queued', 'running', 'waiting', 'success', 'failed', 'cancelled')",
                name="ck_automation_runs_status",
            ),
            # One run per schedule slot, however many schedulers are ticking.
            sa.UniqueConstraint(
                "workspace_id", "automation_id", "slot", name="uq_automation_runs_slot"
            ),
        ),
    )
    op.create_index(
        "ix_automation_runs_automation", "automation_runs", ["workspace_id", "automation_id", "created_at"]
    )
    op.create_index(
        "ix_automation_runs_open",
        "automation_runs",
        ["status", "resume_at"],
        postgresql_where=sa.text("status IN ('queued', 'running', 'waiting')"),
    )


def downgrade() -> None:
    op.drop_table("automation_runs")
    op.drop_table("automation_events")
    op.drop_column("automation_stores", "listening")
