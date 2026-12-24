"""GitHub: a lasting log of what happened in each tracked repository.

Every update GitHub sends (pushes, pull requests and issues opened, merged or
closed, branches made or deleted) and every issue ORION opens there.

Revision ID: 0044_github_events
Revises: 0043_task_teams
Create Date: 2026-12-31
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0044_github_events"
down_revision: str | None = "0043_task_teams"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)


T = "github_events"


def upgrade() -> None:
    op.create_table(
        T,
        sa.Column("id", UUID, server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("workspace_id", UUID, nullable=False),
        sa.Column("created_by", UUID, nullable=True),
        sa.Column("created_at", TS, server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", TS, server_default=sa.text("now()"), nullable=False),
        sa.Column("repo_id", sa.BigInteger(), nullable=False),
        sa.Column("repo", sa.String(200), nullable=False),
        sa.Column("kind", sa.String(24), nullable=False),
        sa.Column("action", sa.String(24), server_default="", nullable=False),
        sa.Column("actor", sa.String(100), nullable=True),
        sa.Column("title", sa.String(300), server_default="", nullable=False),
        sa.Column("number", sa.Integer(), nullable=True),
        sa.Column("ref", sa.String(255), nullable=True),
        sa.Column("url", sa.String(400), server_default="", nullable=False),
        sa.Column("at", TS, nullable=False),
        sa.PrimaryKeyConstraint("id", name=f"pk_{T}"),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], name=f"fk_{T}_workspace_id_workspaces", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name=f"fk_{T}_created_by_users", ondelete="SET NULL"
        ),
    )
    for column in ("workspace_id", "created_by"):
        op.create_index(f"ix_{T}_{column}", T, [column])
    op.create_index(f"ix_{T}_repo_at", T, ["workspace_id", "repo_id", "at"])


def downgrade() -> None:
    op.drop_table(T)
