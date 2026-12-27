"""Leave requests can name who should decide them.

leave_requests.approver_id: the Owner, Admin or manager the person sent their
request to. Empty for older requests and when they chose nobody in particular.

Revision ID: 0046_leave_approver
Revises: 0045_team_access
Create Date: 2026-12-31
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0046_leave_approver"
down_revision: str | None = "0045_team_access"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

T = "leave_requests"


def upgrade() -> None:
    op.add_column(T, sa.Column("approver_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.create_foreign_key(
        "fk_leave_requests_approver_id_users",
        T,
        "users",
        ["approver_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index("ix_leave_requests_approver_id", T, ["approver_id"])


def downgrade() -> None:
    op.drop_index("ix_leave_requests_approver_id", table_name=T)
    op.drop_constraint("fk_leave_requests_approver_id_users", T, type_="foreignkey")
    op.drop_column(T, "approver_id")
