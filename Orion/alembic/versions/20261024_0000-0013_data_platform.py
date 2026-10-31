"""Data platform: schema governance, lakehouse catalog, lineage, durable query history.

- schema_registry: compatibility policy, owner, description, data contract
- schema_versions: approval status, change note, breaking flag, reviewer
- lakehouse_tables: catalog of Delta tables per (namespace, name, layer)
- lakehouse_commits: idempotent ingestion — one commit per (table, idempotency key)
- lineage_edges: source → schema → run → lakehouse table → warehouse relation
- warehouse_queries: durable, per-user query history

Revision ID: 0013_data_platform
Revises: 0012_workspace_plans
Create Date: 2026-10-24
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0013_data_platform"
down_revision: str | None = "0012_workspace_plans"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)


def _base(table: str) -> list[sa.Column | sa.Constraint]:
    """id, workspace_id, created_by, timestamps — the WorkspaceEntity columns."""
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
    # ── schema governance
    op.add_column("schema_registry", sa.Column("description", sa.Text(), nullable=True))
    op.add_column("schema_registry", sa.Column("owner", sa.String(200), nullable=True))
    op.add_column("schema_registry", sa.Column("compatibility", sa.String(24), server_default="BACKWARD", nullable=False))
    op.add_column("schema_registry", sa.Column("contract", postgresql.JSONB(), server_default="{}", nullable=False))
    op.add_column("schema_versions", sa.Column("status", sa.String(24), server_default="PUBLISHED", nullable=False))
    op.add_column("schema_versions", sa.Column("change_note", sa.Text(), nullable=True))
    op.add_column("schema_versions", sa.Column("breaking", sa.Boolean(), server_default=sa.false(), nullable=False))
    op.add_column("schema_versions", sa.Column("reviewed_by", UUID, nullable=True))
    op.add_column("schema_versions", sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True))

    # ── lakehouse catalog
    op.create_table(
        "lakehouse_tables",
        *_base("lakehouse_tables"),
        sa.Column("namespace", sa.String(100), nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("layer", sa.String(16), nullable=False),
        sa.Column("table_uri", sa.Text(), nullable=False),
        sa.Column("table_format", sa.String(16), server_default="delta", nullable=False),
        sa.Column("schema_registry_id", UUID, nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("row_count", sa.BigInteger(), server_default="0", nullable=False),
        sa.Column("table_version", sa.Integer(), nullable=True),
        sa.Column("last_commit_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("warehouse_relation", sa.String(300), nullable=True),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["schema_registry_id"], ["schema_registry.id"], name="fk_lakehouse_tables_schema_registry_id", ondelete="SET NULL"),
        sa.UniqueConstraint("workspace_id", "namespace", "name", "layer", name="uq_lakehouse_tables_ws_ns_name_layer"),
        sa.CheckConstraint("layer in ('bronze','silver','gold')", name="ck_lakehouse_tables_layer"),
    )
    op.create_index("ix_lakehouse_tables_workspace_id", "lakehouse_tables", ["workspace_id"])
    op.create_index("ix_lakehouse_tables_created_by", "lakehouse_tables", ["created_by"])

    op.create_table(
        "lakehouse_commits",
        *_base("lakehouse_commits"),
        sa.Column("table_id", UUID, nullable=False),
        sa.Column("idempotency_key", sa.String(120), nullable=False),
        sa.Column("run_id", UUID, nullable=True),
        sa.Column("operation", sa.String(24), nullable=False),
        sa.Column("rows_written", sa.Integer(), nullable=False),
        sa.Column("rows_rejected", sa.Integer(), server_default="0", nullable=False),
        sa.Column("table_version", sa.Integer(), nullable=True),
        sa.Column("schema_version", sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(["table_id"], ["lakehouse_tables.id"], name="fk_lakehouse_commits_table_id", ondelete="CASCADE"),
        sa.UniqueConstraint("table_id", "idempotency_key", name="uq_lakehouse_commits_table_key"),
    )
    op.create_index("ix_lakehouse_commits_workspace_id", "lakehouse_commits", ["workspace_id"])
    op.create_index("ix_lakehouse_commits_created_by", "lakehouse_commits", ["created_by"])

    # ── lineage
    op.create_table(
        "lineage_edges",
        *_base("lineage_edges"),
        sa.Column("from_kind", sa.String(32), nullable=False),
        sa.Column("from_ref", sa.String(300), nullable=False),
        sa.Column("from_label", sa.String(300), nullable=True),
        sa.Column("to_kind", sa.String(32), nullable=False),
        sa.Column("to_ref", sa.String(300), nullable=False),
        sa.Column("to_label", sa.String(300), nullable=True),
        sa.Column("relation", sa.String(32), nullable=False),
        sa.Column("run_id", UUID, nullable=True),
        sa.UniqueConstraint("workspace_id", "from_kind", "from_ref", "to_kind", "to_ref", name="uq_lineage_edges_ws_from_to"),
    )
    op.create_index("ix_lineage_edges_workspace_id", "lineage_edges", ["workspace_id"])
    op.create_index("ix_lineage_edges_created_by", "lineage_edges", ["created_by"])
    op.create_index("ix_lineage_edges_ws_from", "lineage_edges", ["workspace_id", "from_kind", "from_ref"])
    op.create_index("ix_lineage_edges_ws_to", "lineage_edges", ["workspace_id", "to_kind", "to_ref"])

    # ── durable warehouse query history
    op.create_table(
        "warehouse_queries",
        *_base("warehouse_queries"),
        sa.Column("sql", sa.Text(), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("row_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("truncated", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("duration_ms", sa.Integer(), server_default="0", nullable=False),
        sa.Column("error", sa.Text(), nullable=True),
    )
    op.create_index("ix_warehouse_queries_workspace_id", "warehouse_queries", ["workspace_id"])
    op.create_index("ix_warehouse_queries_created_by", "warehouse_queries", ["created_by"])
    op.create_index("ix_warehouse_queries_ws_created", "warehouse_queries", ["workspace_id", "created_at"])


def downgrade() -> None:
    op.drop_table("warehouse_queries")
    op.drop_table("lineage_edges")
    op.drop_table("lakehouse_commits")
    op.drop_table("lakehouse_tables")
    for col in ("reviewed_at", "reviewed_by", "breaking", "change_note", "status"):
        op.drop_column("schema_versions", col)
    for col in ("contract", "compatibility", "owner", "description"):
        op.drop_column("schema_registry", col)
