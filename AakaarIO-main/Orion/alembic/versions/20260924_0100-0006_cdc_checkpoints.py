"""Phase 8: cdc_checkpoints.

Revision ID: 0006_cdc_checkpoints
Revises: 0005_semantic_embeddings
Create Date: 2026-09-24
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0006_cdc_checkpoints"
down_revision: str | None = "0005_semantic_embeddings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "cdc_checkpoints",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("table_name", sa.String(length=200), nullable=False),
        sa.Column("key_column", sa.String(length=200), nullable=False),
        sa.Column(
            "last_snapshot",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default="{}",
            nullable=False,
        ),
        sa.Column("last_polled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name="pk_cdc_checkpoints"),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            name="fk_cdc_checkpoints_workspace_id_workspaces",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name="fk_cdc_checkpoints_created_by_users",
            ondelete="SET NULL",
        ),
        sa.UniqueConstraint(
            "workspace_id", "table_name", name="uq_cdc_checkpoints_workspace_id_table_name"
        ),
    )
    op.create_index("ix_cdc_checkpoints_workspace_id", "cdc_checkpoints", ["workspace_id"])
    op.create_index("ix_cdc_checkpoints_created_by", "cdc_checkpoints", ["created_by"])


def downgrade() -> None:
    op.drop_table("cdc_checkpoints")
