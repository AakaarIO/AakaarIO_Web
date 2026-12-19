"""Notes (and logged emails) on leads too, not only contacts and companies.

QA ORN-39: "Send email" on a lead opened the mail app and left no record;
"Log this email" saves what was sent as a note on the lead.

Revision ID: 0039_lead_notes
Revises: 0038_crm_owners_and_lead_deal
Create Date: 2026-12-28
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0039_lead_notes"
down_revision: str | None = "0038_crm_owners_and_lead_deal"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint(op.f("ck_record_notes_entity_type"), "record_notes", type_="check")
    op.create_check_constraint(
        "entity_type", "record_notes", "entity_type IN ('contact', 'company', 'lead')"
    )


def downgrade() -> None:
    op.execute("DELETE FROM record_notes WHERE entity_type = 'lead'")
    op.drop_constraint(op.f("ck_record_notes_entity_type"), "record_notes", type_="check")
    op.create_check_constraint(
        "entity_type", "record_notes", "entity_type IN ('contact', 'company')"
    )
