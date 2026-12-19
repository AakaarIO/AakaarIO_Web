"""Contacts and companies get an owner picked from the team; a converted lead links its deal.

The owner of a contact or company was free text, so it couldn't follow the
person (QA ORN-08). owner_id points at the teammate; `owner` keeps the name.
Existing free-text owners are matched to a teammate when exactly one has
that name. A lead converted with a deal now remembers the deal (ORN-10).

Revision ID: 0038_crm_owners_and_lead_deal
Revises: 0037_notification_invites
Create Date: 2026-12-28
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0038_crm_owners_and_lead_deal"
down_revision: str | None = "0037_notification_invites"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    for table in ("contacts", "companies"):
        op.add_column(table, sa.Column("owner_id", sa.UUID(), nullable=True))
        op.create_foreign_key(
            f"fk_{table}_owner_id_users", table, "users", ["owner_id"], ["id"], ondelete="SET NULL"
        )
        op.create_index(f"ix_{table}_owner_id", table, ["owner_id"])
        # a typed owner name that matches exactly one teammate becomes that teammate
        op.execute(
            sa.text(
                f"""
                UPDATE {table} t SET owner_id = u.id
                FROM users u
                WHERE t.owner_id IS NULL AND t.owner IS NOT NULL
                  AND u.workspace_id = t.workspace_id
                  AND lower(trim(u.full_name)) = lower(trim(t.owner))
                  AND (SELECT count(*) FROM users v
                       WHERE v.workspace_id = t.workspace_id
                         AND lower(trim(v.full_name)) = lower(trim(t.owner))) = 1
                """
            )
        )
    op.add_column("leads", sa.Column("converted_deal_id", sa.UUID(), nullable=True))
    op.create_foreign_key(
        "fk_leads_converted_deal_id_deals",
        "leads",
        "deals",
        ["converted_deal_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint("fk_leads_converted_deal_id_deals", "leads", type_="foreignkey")
    op.drop_column("leads", "converted_deal_id")
    for table in ("companies", "contacts"):
        op.drop_index(f"ix_{table}_owner_id", table_name=table)
        op.drop_constraint(f"fk_{table}_owner_id_users", table, type_="foreignkey")
        op.drop_column(table, "owner_id")
