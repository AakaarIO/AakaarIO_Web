"""Platform workspace: governed semantic layer, integration connections.

- semantic_metrics: owner, status, version (current published version)
- semantic_metric_versions: immutable history of every published definition
- integration_connections: one row per (workspace, provider) — credentials
  only as vault ciphertext, plus the last *verified* connection check

Revision ID: 0014_platform_workspace
Revises: 0013_data_platform
Create Date: 2026-10-25
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0014_platform_workspace"
down_revision: str | None = "0013_data_platform"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)


def _base(table: str) -> list[sa.Column | sa.Constraint]:
    return [
        sa.Column("id", UUID, server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("workspace_id", UUID, nullable=False),
        sa.Column("created_by", UUID, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id", name=f"pk_{table}"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], name=f"fk_{table}_workspace_id_workspaces", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], name=f"fk_{table}_created_by_users", ondelete="SET NULL"),
    ]


def upgrade() -> None:
    op.add_column("semantic_metrics", sa.Column("owner", sa.String(200), nullable=True))
    op.add_column("semantic_metrics", sa.Column("status", sa.String(16), server_default="published", nullable=False))
    op.add_column("semantic_metrics", sa.Column("version", sa.Integer(), server_default="1", nullable=False))

    op.create_table(
        "semantic_metric_versions",
        *_base("semantic_metric_versions"),
        sa.Column("metric_id", UUID, nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("definition", postgresql.JSONB(), nullable=False),
        sa.Column("change_note", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(["metric_id"], ["semantic_metrics.id"], name="fk_semantic_metric_versions_metric_id_semantic_metrics", ondelete="CASCADE"),
        sa.UniqueConstraint("metric_id", "version", name="uq_semantic_metric_versions_metric_version"),
    )
    op.create_index("ix_semantic_metric_versions_workspace_id", "semantic_metric_versions", ["workspace_id"])
    op.create_index("ix_semantic_metric_versions_created_by", "semantic_metric_versions", ["created_by"])
    # existing metrics get their current definition as version 1
    op.execute("""
        INSERT INTO semantic_metric_versions (workspace_id, created_by, metric_id, version, definition, change_note)
        SELECT workspace_id, created_by, id, 1,
               jsonb_build_object('description', description, 'database', warehouse_database, 'schema', warehouse_schema,
                                  'table', table_name, 'measure_column', measure_column, 'aggregation', aggregation,
                                  'filters', filters, 'dimensions', dimensions),
               'Existing definition'
        FROM semantic_metrics
    """)

    op.create_table(
        "integration_connections",
        *_base("integration_connections"),
        sa.Column("provider", sa.String(40), nullable=False),
        sa.Column("status", sa.String(16), server_default="connected", nullable=False),
        sa.Column("scopes", postgresql.JSONB(), server_default="[]", nullable=False),
        sa.Column("encrypted_credential", sa.LargeBinary(), nullable=True),
        sa.Column("external_account", sa.String(200), nullable=True),
        sa.Column("connected_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_check_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_check_ok", sa.Boolean(), nullable=True),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.UniqueConstraint("workspace_id", "provider", name="uq_integration_connections_ws_provider"),
    )
    op.create_index("ix_integration_connections_workspace_id", "integration_connections", ["workspace_id"])
    op.create_index("ix_integration_connections_created_by", "integration_connections", ["created_by"])


def downgrade() -> None:
    op.drop_index("ix_integration_connections_created_by", table_name="integration_connections")
    op.drop_index("ix_integration_connections_workspace_id", table_name="integration_connections")
    op.drop_table("integration_connections")
    op.drop_index("ix_semantic_metric_versions_created_by", table_name="semantic_metric_versions")
    op.drop_index("ix_semantic_metric_versions_workspace_id", table_name="semantic_metric_versions")
    op.drop_table("semantic_metric_versions")
    op.drop_column("semantic_metrics", "version")
    op.drop_column("semantic_metrics", "status")
    op.drop_column("semantic_metrics", "owner")
