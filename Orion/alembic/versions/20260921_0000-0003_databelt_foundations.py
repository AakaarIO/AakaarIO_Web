"""Phase 4 Data Belt foundations: run progress columns, data_sources.

Revision ID: 0003_databelt_foundations
Revises: 0002_crm_core_domain
Create Date: 2026-09-21
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003_databelt_foundations"
down_revision: str | None = "0002_crm_core_domain"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CONNECTOR_TYPE = postgresql.ENUM(
    "CSV", "POSTGRES", "S3", name="connector_type", create_type=False
)


def upgrade() -> None:
    # ── extend the shared runs table (not a parallel one) ──────────────────
    op.add_column(
        "runs",
        sa.Column("progress", sa.Numeric(5, 2), server_default="0", nullable=False),
    )
    op.add_column(
        "runs",
        sa.Column("records_processed", sa.Integer(), server_default="0", nullable=False),
    )

    # ── data_sources ─────────────────────────────────────────────────────
    CONNECTOR_TYPE.create(op.get_bind(), checkfirst=True)
    op.create_table(
        "data_sources",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("connector_type", CONNECTOR_TYPE, nullable=False),
        sa.Column(
            "config", postgresql.JSONB(astext_type=sa.Text()), server_default="{}", nullable=False
        ),
        sa.Column("encrypted_credential", sa.LargeBinary(), nullable=True),
        sa.Column("last_test_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_test_ok", sa.Boolean(), nullable=True),
        sa.Column("last_test_message", sa.Text(), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.PrimaryKeyConstraint("id", name="pk_data_sources"),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            name="fk_data_sources_workspace_id_workspaces",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_data_sources_created_by_users", ondelete="SET NULL"
        ),
    )
    op.create_index("ix_data_sources_workspace_id", "data_sources", ["workspace_id"])
    op.create_index("ix_data_sources_created_by", "data_sources", ["created_by"])


def downgrade() -> None:
    op.drop_table("data_sources")
    CONNECTOR_TYPE.drop(op.get_bind(), checkfirst=True)
    op.drop_column("runs", "records_processed")
    op.drop_column("runs", "progress")
