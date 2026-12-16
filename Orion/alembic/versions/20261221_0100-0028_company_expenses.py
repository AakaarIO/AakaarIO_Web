"""Company expenses (the Company page's spend, beside the automatic plan and AI costs).

Revision ID: 0028_company_expenses
Revises: 0027_login_codes
Create Date: 2026-12-21
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0028_company_expenses"
down_revision: str | None = "0027_login_codes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "company_expenses",
        sa.Column("id", UUID, server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("workspace_id", UUID, nullable=False),
        sa.Column("created_by", UUID, nullable=True),
        sa.Column("created_at", TS, server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", TS, server_default=sa.text("now()"), nullable=False),
        sa.Column("spent_on", sa.Date(), nullable=False),
        sa.Column("category", sa.String(40), nullable=False),
        sa.Column("vendor", sa.String(120), nullable=False),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("currency", sa.String(3), server_default="INR", nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_company_expenses"),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            name="fk_company_expenses_workspace_id_workspaces",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name="fk_company_expenses_created_by_users",
            ondelete="SET NULL",
        ),
    )
    op.create_index("ix_company_expenses_workspace_id", "company_expenses", ["workspace_id"])
    op.create_index("ix_company_expenses_created_by", "company_expenses", ["created_by"])
    op.create_index("ix_company_expenses_month", "company_expenses", ["workspace_id", "spent_on"])


def downgrade() -> None:
    op.drop_index("ix_company_expenses_month", table_name="company_expenses")
    op.drop_index("ix_company_expenses_created_by", table_name="company_expenses")
    op.drop_index("ix_company_expenses_workspace_id", table_name="company_expenses")
    op.drop_table("company_expenses")
