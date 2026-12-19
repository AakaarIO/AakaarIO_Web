"""Deals: owner, expected close date and description; every workspace gets a full pipeline.

Before this, a new deal's close date, owner and description were never saved
(the Deals page showed made-up values), and workspaces whose stages came from
the AakaarIO customer lifecycle had no Won or Lost stage, so "Mark won" sent
an empty stage id and failed. A workspace with no stages at all (made outside
AakaarIO sign-in) couldn't create a deal; it gets the default pipeline.

Revision ID: 0036_deal_details
Revises: 0035_merge_0034_heads
Create Date: 2026-12-28
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0036_deal_details"
down_revision: str | None = "0035_merge_0034_heads"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("deals", sa.Column("owner_id", sa.UUID(), nullable=True))
    op.add_column("deals", sa.Column("expected_close_date", sa.Date(), nullable=True))
    op.add_column("deals", sa.Column("description", sa.Text(), nullable=True))
    op.create_foreign_key(
        "fk_deals_owner_id_users", "deals", "users", ["owner_id"], ["id"], ondelete="SET NULL"
    )
    op.create_index("ix_deals_owner_id", "deals", ["owner_id"])

    # A workspace with no stages at all gets the default pipeline.
    op.execute(
        sa.text(
            """
            INSERT INTO pipeline_stages
                (id, workspace_id, name, "order", is_won, is_lost, created_at, updated_at)
            SELECT gen_random_uuid(), w.id, d.name, d.ord, d.won, d.lost, now(), now()
            FROM workspaces w
            CROSS JOIN (VALUES
                ('Lead', 10, false, false), ('Qualified', 20, false, false),
                ('Proposal', 30, false, false), ('Negotiation', 40, false, false),
                ('Won', 90, true, false), ('Lost', 99, false, true)
            ) AS d(name, ord, won, lost)
            WHERE NOT EXISTS (SELECT 1 FROM pipeline_stages s WHERE s.workspace_id = w.id)
            """
        )
    )

    # A Won and a Lost stage for every workspace that has a pipeline without one.
    # The name gets a suffix if a non-terminal stage already uses it.
    for flag, name, order in (("is_won", "Won", 900), ("is_lost", "Lost", 990)):
        op.execute(
            sa.text(
                f"""
                INSERT INTO pipeline_stages
                    (id, workspace_id, name, "order", is_won, is_lost, created_at, updated_at)
                SELECT gen_random_uuid(), ws.workspace_id,
                       CASE WHEN EXISTS (
                           SELECT 1 FROM pipeline_stages t
                           WHERE t.workspace_id = ws.workspace_id AND t.name = :name
                       ) THEN :name || ' (closed)' ELSE :name END,
                       :order, {"true" if flag == "is_won" else "false"},
                       {"true" if flag == "is_lost" else "false"}, now(), now()
                FROM (SELECT DISTINCT workspace_id FROM pipeline_stages) ws
                WHERE NOT EXISTS (
                    SELECT 1 FROM pipeline_stages s
                    WHERE s.workspace_id = ws.workspace_id AND s.{flag}
                )
                """
            ).bindparams(name=name, order=order)
        )


def downgrade() -> None:
    op.drop_index("ix_deals_owner_id", table_name="deals")
    op.drop_constraint("fk_deals_owner_id_users", "deals", type_="foreignkey")
    op.drop_column("deals", "description")
    op.drop_column("deals", "expected_close_date")
    op.drop_column("deals", "owner_id")
    # The Won/Lost stages stay: deals may already be in them, and an empty
    # Won/Lost stage is harmless on the older code.
