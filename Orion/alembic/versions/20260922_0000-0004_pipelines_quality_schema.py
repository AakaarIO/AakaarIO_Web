"""Phase 5: pipelines, dag_nodes, dag_edges, quality_rules, schema_registry,
schema_versions.

Revision ID: 0004_pipelines_quality_schema
Revises: 0003_databelt_foundations
Create Date: 2026-09-22
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0004_pipelines_quality_schema"
down_revision: str | None = "0003_databelt_foundations"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

NODE_TYPE = postgresql.ENUM(
    "SOURCE", "TRANSFORM", "QUALITY_CHECK", "WAREHOUSE_LOAD", "CUSTOM",
    name="node_type", create_type=False,
)
QUALITY_RULE_TYPE = postgresql.ENUM(
    "NULL", "DUPLICATE", "TYPE", "UNIQUENESS", "RANGE", "REGEX", "FRESHNESS",
    "REFERENTIAL_INTEGRITY", "CUSTOM_SQL",
    name="quality_rule_type", create_type=False,
)
QUALITY_POLICY = postgresql.ENUM(
    "WARN", "FAIL", "QUARANTINE", "AUTO_FIX", name="quality_policy", create_type=False
)


def _id_col() -> sa.Column:
    return sa.Column(
        "id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False
    )


def _timestamp_cols() -> list[sa.Column]:
    return [
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
    ]


def upgrade() -> None:
    # ── pipelines ────────────────────────────────────────────────────────
    op.create_table(
        "pipelines",
        _id_col(),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        *_timestamp_cols(),
        sa.PrimaryKeyConstraint("id", name="pk_pipelines"),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], name="fk_pipelines_workspace_id_workspaces", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_pipelines_created_by_users", ondelete="SET NULL"
        ),
        sa.UniqueConstraint("workspace_id", "name", name="uq_pipelines_workspace_id_name"),
    )
    op.create_index("ix_pipelines_workspace_id", "pipelines", ["workspace_id"])
    op.create_index("ix_pipelines_created_by", "pipelines", ["created_by"])

    # ── dag_nodes ────────────────────────────────────────────────────────
    NODE_TYPE.create(op.get_bind(), checkfirst=True)
    op.create_table(
        "dag_nodes",
        _id_col(),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("pipeline_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("key", sa.String(length=100), nullable=False),
        sa.Column("node_type", NODE_TYPE, nullable=False),
        sa.Column(
            "config", postgresql.JSONB(astext_type=sa.Text()), server_default="{}", nullable=False
        ),
        *_timestamp_cols(),
        sa.PrimaryKeyConstraint("id", name="pk_dag_nodes"),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], name="fk_dag_nodes_workspace_id_workspaces", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_dag_nodes_created_by_users", ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["pipeline_id"], ["pipelines.id"], name="fk_dag_nodes_pipeline_id_pipelines", ondelete="CASCADE"
        ),
        sa.UniqueConstraint("pipeline_id", "key", name="uq_dag_nodes_pipeline_id_key"),
    )
    op.create_index("ix_dag_nodes_workspace_id", "dag_nodes", ["workspace_id"])
    op.create_index("ix_dag_nodes_created_by", "dag_nodes", ["created_by"])
    op.create_index("ix_dag_nodes_pipeline_id", "dag_nodes", ["pipeline_id"])

    # ── dag_edges ────────────────────────────────────────────────────────
    op.create_table(
        "dag_edges",
        _id_col(),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("pipeline_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("from_node_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("to_node_id", postgresql.UUID(as_uuid=True), nullable=False),
        *_timestamp_cols(),
        sa.PrimaryKeyConstraint("id", name="pk_dag_edges"),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], name="fk_dag_edges_workspace_id_workspaces", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_dag_edges_created_by_users", ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["pipeline_id"], ["pipelines.id"], name="fk_dag_edges_pipeline_id_pipelines", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["from_node_id"], ["dag_nodes.id"], name="fk_dag_edges_from_node_id_dag_nodes", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["to_node_id"], ["dag_nodes.id"], name="fk_dag_edges_to_node_id_dag_nodes", ondelete="CASCADE"
        ),
        sa.UniqueConstraint(
            "pipeline_id", "from_node_id", "to_node_id", name="uq_dag_edges_pipeline_from_to"
        ),
    )
    op.create_index("ix_dag_edges_workspace_id", "dag_edges", ["workspace_id"])
    op.create_index("ix_dag_edges_created_by", "dag_edges", ["created_by"])
    op.create_index("ix_dag_edges_pipeline_id", "dag_edges", ["pipeline_id"])

    # ── quality_rules ────────────────────────────────────────────────────
    QUALITY_RULE_TYPE.create(op.get_bind(), checkfirst=True)
    QUALITY_POLICY.create(op.get_bind(), checkfirst=True)
    op.create_table(
        "quality_rules",
        _id_col(),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("dag_node_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("rule_type", QUALITY_RULE_TYPE, nullable=False),
        sa.Column("policy", QUALITY_POLICY, nullable=False),
        sa.Column(
            "config", postgresql.JSONB(astext_type=sa.Text()), server_default="{}", nullable=False
        ),
        *_timestamp_cols(),
        sa.PrimaryKeyConstraint("id", name="pk_quality_rules"),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], name="fk_quality_rules_workspace_id_workspaces", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_quality_rules_created_by_users", ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["dag_node_id"], ["dag_nodes.id"], name="fk_quality_rules_dag_node_id_dag_nodes", ondelete="CASCADE"
        ),
    )
    op.create_index("ix_quality_rules_workspace_id", "quality_rules", ["workspace_id"])
    op.create_index("ix_quality_rules_created_by", "quality_rules", ["created_by"])
    op.create_index("ix_quality_rules_dag_node_id", "quality_rules", ["dag_node_id"])

    # ── schema_registry / schema_versions ───────────────────────────────
    op.create_table(
        "schema_registry",
        _id_col(),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("dataset_key", sa.String(length=300), nullable=False),
        *_timestamp_cols(),
        sa.PrimaryKeyConstraint("id", name="pk_schema_registry"),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], name="fk_schema_registry_workspace_id_workspaces", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_schema_registry_created_by_users", ondelete="SET NULL"
        ),
        sa.UniqueConstraint(
            "workspace_id", "dataset_key", name="uq_schema_registry_workspace_id_dataset_key"
        ),
    )
    op.create_index("ix_schema_registry_workspace_id", "schema_registry", ["workspace_id"])
    op.create_index("ix_schema_registry_created_by", "schema_registry", ["created_by"])

    op.create_table(
        "schema_versions",
        _id_col(),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("schema_registry_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("columns", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        *_timestamp_cols(),
        sa.PrimaryKeyConstraint("id", name="pk_schema_versions"),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], name="fk_schema_versions_workspace_id_workspaces", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_schema_versions_created_by_users", ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["schema_registry_id"], ["schema_registry.id"],
            name="fk_schema_versions_schema_registry_id_schema_registry", ondelete="CASCADE",
        ),
        sa.UniqueConstraint(
            "schema_registry_id", "version", name="uq_schema_versions_registry_id_version"
        ),
    )
    op.create_index("ix_schema_versions_workspace_id", "schema_versions", ["workspace_id"])
    op.create_index("ix_schema_versions_created_by", "schema_versions", ["created_by"])
    op.create_index(
        "ix_schema_versions_registry_version", "schema_versions", ["schema_registry_id", "version"]
    )


def downgrade() -> None:
    op.drop_table("schema_versions")
    op.drop_table("schema_registry")
    op.drop_table("quality_rules")
    QUALITY_POLICY.drop(op.get_bind(), checkfirst=True)
    QUALITY_RULE_TYPE.drop(op.get_bind(), checkfirst=True)
    op.drop_table("dag_edges")
    op.drop_table("dag_nodes")
    NODE_TYPE.drop(op.get_bind(), checkfirst=True)
    op.drop_table("pipelines")
