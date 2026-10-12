"""Retire the legacy "premium" plan: it was a placeholder for what is now
ORION Pro, and having both confused people. Existing accounts become
orion_pro; the code keeps "premium" only as a read-time alias.

Revision ID: 0005
Revises: 0004
Create Date: 2026-10-12
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0005"
down_revision: Union[str, None] = "0004"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.get_bind().execute(sa.text("UPDATE \"user\" SET plan = 'orion_pro' WHERE plan = 'premium'"))


def downgrade() -> None:
    pass  # not reversible on purpose: there is no separate premium plan any more
