"""GitHub: the workspace's connection, and the issue behind each linked task.

Revision ID: 0021_github_issues
Revises: 0020_secure_vault
Create Date: 2026-12-14
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0021_github_issues"
down_revision: str | None = "0020_secure_vault"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)


def _entity(table: str, *columns: sa.Column, constraints: tuple = ()) -> None:
    """A tenant-owned table: id, workspace_id, created_by, timestamps (rule 2)."""
    op.create_table(
        table,
        sa.Column("id", UUID, server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("workspace_id", UUID, nullable=False),
        sa.Column("created_by", UUID, nullable=True),
        sa.Column("created_at", TS, server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", TS, server_default=sa.text("now()"), nullable=False),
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
    _entity(
        "github_connections",
        sa.Column("installation_id", sa.BigInteger(), nullable=False),
        sa.Column("account", sa.String(100), nullable=False),
        sa.Column("account_type", sa.String(20), nullable=False),
        sa.Column("available", postgresql.JSONB(), server_default="[]", nullable=False),
        sa.Column("chosen", postgresql.JSONB(), server_default="[]", nullable=False),
        sa.Column("status", sa.String(16), server_default="connected", nullable=False),
        constraints=(
            sa.UniqueConstraint("workspace_id", name="uq_github_connections_workspace_id"),
            sa.CheckConstraint(
                "status IN ('connected', 'removed')", name="ck_github_connections_status"
            ),
        ),
    )
    op.create_index(
        "ix_github_connections_installation_id", "github_connections", ["installation_id"]
    )
    _entity(
        "github_links",
        sa.Column("task_id", UUID, nullable=False),
        sa.Column("repo_id", sa.BigInteger(), nullable=False),
        sa.Column("repo", sa.String(200), nullable=False),
        sa.Column("board", sa.Integer(), nullable=True),
        sa.Column("board_state", sa.String(16), server_default="none", nullable=False),
        sa.Column("issue_number", sa.Integer(), nullable=True),
        sa.Column("issue_id", sa.BigInteger(), nullable=True),
        sa.Column("issue_url", sa.String(400), nullable=True),
        sa.Column("issue_state", sa.String(8), nullable=True),
        sa.Column("remote_at", TS, nullable=True),
        sa.Column("status", sa.String(16), server_default="pending", nullable=False),
        sa.Column("attempts", sa.SmallInteger(), server_default="0", nullable=False),
        sa.Column("next_try", TS, server_default=sa.text("now()"), nullable=False),
        sa.Column("error", sa.String(300), nullable=True),
        sa.Column("send_text", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("revision", sa.Integer(), server_default="0", nullable=False),
        sa.Column("lease_until", TS, nullable=True),
        constraints=(
            sa.ForeignKeyConstraint(
                ["task_id"], ["tasks.id"], name="fk_github_links_task_id_tasks", ondelete="CASCADE"
            ),
            sa.UniqueConstraint("task_id", name="uq_github_links_task_id"),
            sa.CheckConstraint(
                "status IN ('pending', 'synced', 'failed')", name="ck_github_links_status"
            ),
            sa.CheckConstraint(
                "board_state IN ('none', 'wanted', 'added', 'refused')",
                name="ck_github_links_board_state",
            ),
        ),
    )
    op.create_index("ix_github_links_issue", "github_links", ["repo_id", "issue_number"])
    op.create_index(
        "ix_github_links_pending",
        "github_links",
        ["next_try"],
        postgresql_where=sa.text("status = 'pending'"),
    )


def downgrade() -> None:
    op.drop_table("github_links")
    op.drop_table("github_connections")
