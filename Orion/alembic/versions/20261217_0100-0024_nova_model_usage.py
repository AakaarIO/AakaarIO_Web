"""What each model did for each kind of Nova work, by month.

Revision ID: 0024_nova_model_usage
Revises: 0023_automation_runs
Create Date: 2026-12-17
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0024_nova_model_usage"
down_revision: str | None = "0023_automation_runs"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)
COUNTS = ("calls", "failed", "tokens_in", "tokens_out", "tokens_cached", "ms")


def upgrade() -> None:
    t = "nova_model_usage"
    op.create_table(
        t,
        sa.Column("id", UUID, server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("workspace_id", UUID, nullable=False),
        sa.Column("created_by", UUID, nullable=True),
        sa.Column("created_at", TS, server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", TS, server_default=sa.text("now()"), nullable=False),
        sa.Column("month", sa.Date(), nullable=False),
        sa.Column("job", sa.String(16), nullable=False),
        sa.Column("model", sa.String(60), nullable=False),
        *(sa.Column(c, sa.BigInteger(), server_default="0", nullable=False) for c in COUNTS),
        sa.PrimaryKeyConstraint("id", name=f"pk_{t}"),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], name=f"fk_{t}_workspace_id_workspaces", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name=f"fk_{t}_created_by_users", ondelete="SET NULL"
        ),
        sa.UniqueConstraint("workspace_id", "month", "job", "model", name=f"uq_{t}_job"),
    )
    op.create_index(f"ix_{t}_workspace_id", t, ["workspace_id"])
    op.create_index(f"ix_{t}_created_by", t, ["created_by"])


def downgrade() -> None:
    op.drop_table("nova_model_usage")
