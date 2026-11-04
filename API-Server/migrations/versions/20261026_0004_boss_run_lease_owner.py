"""boss run lease owner

Revision ID: 0004
Revises: 0003
Create Date: 2026-10-26 22:00:44.193481
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import sqlmodel


revision: str = '0004'
down_revision: Union[str, None] = '0003'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_ = sqlmodel


def upgrade() -> None:
    # A database made by create_all from newer models already has the column.
    if "lease_owner" in {c["name"] for c in sa.inspect(op.get_bind()).get_columns("boss_runs")}:
        return
    with op.batch_alter_table('boss_runs', schema=None) as batch_op:
        batch_op.add_column(sa.Column('lease_owner', sqlmodel.sql.sqltypes.AutoString(length=96), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('boss_runs', schema=None) as batch_op:
        batch_op.drop_column('lease_owner')

