"""Nova: conversations, monthly use, and which GitHub repositories it may read.

Revision ID: 0022_nova
Revises: 0021_github_issues
Create Date: 2026-12-15
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0022_nova"
down_revision: str | None = "0021_github_issues"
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
        "nova_chats",
        sa.Column("user_id", UUID, nullable=False),
        sa.Column("title", sa.String(120), nullable=False),
        constraints=(
            sa.ForeignKeyConstraint(
                ["user_id"], ["users.id"], name="fk_nova_chats_user_id_users", ondelete="CASCADE"
            ),
        ),
    )
    op.create_index("ix_nova_chats_user_id", "nova_chats", ["user_id"])
    _entity(
        "nova_messages",
        sa.Column("chat_id", UUID, nullable=False),
        sa.Column("role", sa.String(8), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("meta", postgresql.JSONB(), server_default="{}", nullable=False),
        constraints=(
            sa.ForeignKeyConstraint(
                ["chat_id"],
                ["nova_chats.id"],
                name="fk_nova_messages_chat_id_nova_chats",
                ondelete="CASCADE",
            ),
            sa.CheckConstraint("role IN ('user', 'nova')", name="ck_nova_messages_role"),
        ),
    )
    op.create_index("ix_nova_messages_chat_id", "nova_messages", ["chat_id"])
    _entity(
        "nova_usage",
        sa.Column("month", sa.Date(), nullable=False),
        sa.Column("questions", sa.Integer(), server_default="0", nullable=False),
        sa.Column("tokens_in", sa.BigInteger(), server_default="0", nullable=False),
        sa.Column("tokens_out", sa.BigInteger(), server_default="0", nullable=False),
        constraints=(
            sa.UniqueConstraint("workspace_id", "month", name="uq_nova_usage_workspace_id_month"),
        ),
    )
    op.add_column(
        "github_connections",
        sa.Column("readable", postgresql.JSONB(), server_default="[]", nullable=False),
    )


def downgrade() -> None:
    op.drop_column("github_connections", "readable")
    op.drop_table("nova_usage")
    op.drop_table("nova_messages")
    op.drop_table("nova_chats")
