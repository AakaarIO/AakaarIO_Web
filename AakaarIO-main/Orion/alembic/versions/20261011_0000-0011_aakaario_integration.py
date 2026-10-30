"""AakaarIO integration + hardening.

* users.token_version / users.external_ref — token revocation, SSO accounts
* workspaces.external_ref — one provisioned workspace per premium AakaarIO user
* external_source/external_id on leads, contacts, deals, tasks — idempotent
  integration upserts (unique per workspace)
* ingested_events — the ingest edge's dedupe ledger and replay log
* automation_stores — workflow-builder storage (was a JSON file on the web server)

Revision ID: 0011_aakaario_integration
Revises: 0010_api_connector
Create Date: 2026-10-11
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0011_aakaario_integration"
down_revision: str | None = "0010_api_connector"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_CRM_TABLES = ("leads", "contacts", "deals", "tasks")


def _entity_columns() -> list[sa.Column]:
    return [
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    ]


def _entity_constraints(table: str) -> list[sa.Constraint]:
    return [
        sa.PrimaryKeyConstraint("id", name=f"pk_{table}"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE",
                                name=f"fk_{table}_workspace_id_workspaces"),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], ondelete="SET NULL",
                                name=f"fk_{table}_created_by_users"),
    ]


def upgrade() -> None:
    op.add_column("users", sa.Column("token_version", sa.Integer(), server_default="0", nullable=False))
    op.add_column("users", sa.Column("external_ref", sa.String(120), nullable=True))
    op.create_index("ix_users_external_ref", "users", ["external_ref"])

    op.add_column("workspaces", sa.Column("external_ref", sa.String(120), nullable=True))
    op.create_unique_constraint("uq_workspaces_external_ref", "workspaces", ["external_ref"])

    for table in _CRM_TABLES:
        op.add_column(table, sa.Column("external_source", sa.String(40), nullable=True))
        op.add_column(table, sa.Column("external_id", sa.String(160), nullable=True))
        op.create_unique_constraint(
            f"uq_{table}_workspace_id_external_source_external_id",
            table, ["workspace_id", "external_source", "external_id"],
        )

    op.create_table(
        "ingested_events",
        *_entity_columns(),
        sa.Column("event_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("event_type", sa.String(64), nullable=False),
        sa.Column("tenant_key", sa.String(64), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("envelope", postgresql.JSONB(), nullable=False),
        sa.Column("status", sa.String(16), server_default="pending", nullable=False),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("processed_at", sa.DateTime(timezone=True), nullable=True),
        *_entity_constraints("ingested_events"),
        sa.UniqueConstraint("workspace_id", "event_id", name="uq_ingested_events_workspace_id_event_id"),
    )
    op.create_index("ix_ingested_events_workspace_id", "ingested_events", ["workspace_id"])
    op.create_index("ix_ingested_events_created_by", "ingested_events", ["created_by"])
    op.create_index("ix_ingested_events_event_type", "ingested_events", ["event_type"])
    op.create_index("ix_ingested_events_pending", "ingested_events", ["workspace_id", "status"])
    op.create_index("ix_ingested_events_tenant", "ingested_events", ["workspace_id", "tenant_key", "event_type"])

    op.create_table(
        "automation_stores",
        *_entity_columns(),
        sa.Column("document", postgresql.JSONB(), server_default="{}", nullable=False),
        sa.Column("version", sa.Integer(), server_default="0", nullable=False),
        *_entity_constraints("automation_stores"),
        sa.UniqueConstraint("workspace_id", name="uq_automation_stores_workspace_id"),
    )
    op.create_index("ix_automation_stores_workspace_id", "automation_stores", ["workspace_id"])
    op.create_index("ix_automation_stores_created_by", "automation_stores", ["created_by"])


def downgrade() -> None:
    op.drop_table("automation_stores")
    op.drop_table("ingested_events")
    for table in _CRM_TABLES:
        op.drop_constraint(f"uq_{table}_workspace_id_external_source_external_id", table, type_="unique")
        op.drop_column(table, "external_id")
        op.drop_column(table, "external_source")
    op.drop_constraint("uq_workspaces_external_ref", "workspaces", type_="unique")
    op.drop_column("workspaces", "external_ref")
    op.drop_index("ix_users_external_ref", table_name="users")
    op.drop_column("users", "external_ref")
    op.drop_column("users", "token_version")
