"""Phase 2 CRM core domain: companies, contacts, pipeline_stages, leads,
deals, tasks.

Revision ID: 0002_crm_core_domain
Revises: 0001_foundation
Create Date: 2026-09-16
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0002_crm_core_domain"
down_revision: str | None = "0001_foundation"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

LEAD_STATUS = postgresql.ENUM(
    "NEW", "CONTACTED", "QUALIFIED", "DISQUALIFIED", "CONVERTED",
    name="lead_status", create_type=False,
)
DEAL_STATUS = postgresql.ENUM("OPEN", "WON", "LOST", name="deal_status", create_type=False)
TASK_STATUS = postgresql.ENUM("OPEN", "COMPLETED", name="task_status", create_type=False)


def _id_col() -> sa.Column:
    return sa.Column(
        "id",
        postgresql.UUID(as_uuid=True),
        server_default=sa.text("gen_random_uuid()"),
        nullable=False,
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
    # ── companies ────────────────────────────────────────────────────────
    op.create_table(
        "companies",
        _id_col(),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("domain", sa.String(length=255), nullable=True),
        sa.Column("industry", sa.String(length=100), nullable=True),
        *_timestamp_cols(),
        sa.PrimaryKeyConstraint("id", name="pk_companies"),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"],
            name="fk_companies_workspace_id_workspaces", ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_companies_created_by_users", ondelete="SET NULL"
        ),
    )
    op.create_index("ix_companies_workspace_id", "companies", ["workspace_id"])
    op.create_index("ix_companies_created_by", "companies", ["created_by"])
    op.create_index("ix_companies_name", "companies", ["name"])

    # ── contacts ─────────────────────────────────────────────────────────
    op.create_table(
        "contacts",
        _id_col(),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("first_name", sa.String(length=100), nullable=False),
        sa.Column("last_name", sa.String(length=100), nullable=False),
        sa.Column("email", sa.String(length=320), nullable=True),
        sa.Column("phone", sa.String(length=50), nullable=True),
        sa.Column("title", sa.String(length=150), nullable=True),
        sa.Column("company_id", postgresql.UUID(as_uuid=True), nullable=True),
        *_timestamp_cols(),
        sa.PrimaryKeyConstraint("id", name="pk_contacts"),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"],
            name="fk_contacts_workspace_id_workspaces", ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_contacts_created_by_users", ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["company_id"], ["companies.id"], name="fk_contacts_company_id_companies", ondelete="SET NULL"
        ),
    )
    op.create_index("ix_contacts_workspace_id", "contacts", ["workspace_id"])
    op.create_index("ix_contacts_created_by", "contacts", ["created_by"])
    op.create_index("ix_contacts_email", "contacts", ["email"])
    op.create_index("ix_contacts_company_id", "contacts", ["company_id"])

    # ── pipeline_stages ──────────────────────────────────────────────────
    op.create_table(
        "pipeline_stages",
        _id_col(),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("order", sa.Integer(), nullable=False),
        sa.Column("is_won", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("is_lost", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        *_timestamp_cols(),
        sa.PrimaryKeyConstraint("id", name="pk_pipeline_stages"),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"],
            name="fk_pipeline_stages_workspace_id_workspaces", ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"],
            name="fk_pipeline_stages_created_by_users", ondelete="SET NULL",
        ),
        sa.UniqueConstraint("workspace_id", "name", name="uq_pipeline_stages_workspace_id_name"),
    )
    op.create_index("ix_pipeline_stages_workspace_id", "pipeline_stages", ["workspace_id"])
    op.create_index("ix_pipeline_stages_created_by", "pipeline_stages", ["created_by"])
    op.create_index("ix_pipeline_stages_order", "pipeline_stages", ["order"])

    # ── leads ────────────────────────────────────────────────────────────
    LEAD_STATUS.create(op.get_bind(), checkfirst=True)
    op.create_table(
        "leads",
        _id_col(),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("first_name", sa.String(length=100), nullable=False),
        sa.Column("last_name", sa.String(length=100), nullable=False),
        sa.Column("email", sa.String(length=320), nullable=True),
        sa.Column("phone", sa.String(length=50), nullable=True),
        sa.Column("company_name", sa.String(length=200), nullable=True),
        sa.Column("source", sa.String(length=100), nullable=True),
        sa.Column("status", LEAD_STATUS, server_default="NEW", nullable=False),
        sa.Column("score", sa.Integer(), server_default="0", nullable=False),
        sa.Column("owner_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("converted_contact_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("converted_company_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("converted_at", sa.DateTime(timezone=True), nullable=True),
        *_timestamp_cols(),
        sa.PrimaryKeyConstraint("id", name="pk_leads"),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], name="fk_leads_workspace_id_workspaces", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_leads_created_by_users", ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["owner_id"], ["users.id"], name="fk_leads_owner_id_users", ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["converted_contact_id"], ["contacts.id"],
            name="fk_leads_converted_contact_id_contacts", ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["converted_company_id"], ["companies.id"],
            name="fk_leads_converted_company_id_companies", ondelete="SET NULL",
        ),
    )
    op.create_index("ix_leads_workspace_id", "leads", ["workspace_id"])
    op.create_index("ix_leads_created_by", "leads", ["created_by"])
    op.create_index("ix_leads_email", "leads", ["email"])
    op.create_index("ix_leads_status", "leads", ["status"])
    op.create_index("ix_leads_score", "leads", ["score"])
    op.create_index("ix_leads_owner_id", "leads", ["owner_id"])

    # ── deals ────────────────────────────────────────────────────────────
    DEAL_STATUS.create(op.get_bind(), checkfirst=True)
    op.create_table(
        "deals",
        _id_col(),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("stage_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("contact_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("company_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("status", DEAL_STATUS, server_default="OPEN", nullable=False),
        sa.Column("realized_revenue", sa.Numeric(14, 2), nullable=True),
        sa.Column("lost_reason", sa.Text(), nullable=True),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        *_timestamp_cols(),
        sa.PrimaryKeyConstraint("id", name="pk_deals"),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], name="fk_deals_workspace_id_workspaces", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_deals_created_by_users", ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["stage_id"], ["pipeline_stages.id"], name="fk_deals_stage_id_pipeline_stages", ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["contact_id"], ["contacts.id"], name="fk_deals_contact_id_contacts", ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["company_id"], ["companies.id"], name="fk_deals_company_id_companies", ondelete="SET NULL"
        ),
    )
    op.create_index("ix_deals_workspace_id", "deals", ["workspace_id"])
    op.create_index("ix_deals_created_by", "deals", ["created_by"])
    op.create_index("ix_deals_stage_id", "deals", ["stage_id"])
    op.create_index("ix_deals_status", "deals", ["status"])

    # ── tasks ────────────────────────────────────────────────────────────
    TASK_STATUS.create(op.get_bind(), checkfirst=True)
    op.create_table(
        "tasks",
        _id_col(),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column("status", TASK_STATUS, server_default="OPEN", nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("assigned_to", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("lead_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("deal_id", postgresql.UUID(as_uuid=True), nullable=True),
        *_timestamp_cols(),
        sa.PrimaryKeyConstraint("id", name="pk_tasks"),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], name="fk_tasks_workspace_id_workspaces", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_tasks_created_by_users", ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["assigned_to"], ["users.id"], name="fk_tasks_assigned_to_users", ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["lead_id"], ["leads.id"], name="fk_tasks_lead_id_leads", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["deal_id"], ["deals.id"], name="fk_tasks_deal_id_deals", ondelete="CASCADE"
        ),
    )
    op.create_index("ix_tasks_workspace_id", "tasks", ["workspace_id"])
    op.create_index("ix_tasks_created_by", "tasks", ["created_by"])
    op.create_index("ix_tasks_status", "tasks", ["status"])
    op.create_index("ix_tasks_assigned_to", "tasks", ["assigned_to"])
    op.create_index("ix_tasks_lead_id", "tasks", ["lead_id"])
    op.create_index("ix_tasks_deal_id", "tasks", ["deal_id"])


def downgrade() -> None:
    op.drop_table("tasks")
    TASK_STATUS.drop(op.get_bind(), checkfirst=True)
    op.drop_table("deals")
    DEAL_STATUS.drop(op.get_bind(), checkfirst=True)
    op.drop_table("leads")
    LEAD_STATUS.drop(op.get_bind(), checkfirst=True)
    op.drop_table("pipeline_stages")
    op.drop_table("contacts")
    op.drop_table("companies")
