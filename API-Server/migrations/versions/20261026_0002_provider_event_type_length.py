"""provider event type length

Revision ID: 0002
Revises: 0001
Create Date: 2026-10-26 21:51:58.713354
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import sqlmodel


revision: str = '0002'
down_revision: Union[str, None] = '0001'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_ = sqlmodel


def upgrade() -> None:
    # Aligns databases created before migrations; a no-op where the type already matches.
    with op.batch_alter_table('billing_provider_events', schema=None) as batch_op:
        batch_op.alter_column('type',
               existing_type=sa.VARCHAR(length=80),
               type_=sqlmodel.sql.sqltypes.AutoString(length=64),
               existing_nullable=False)



def downgrade() -> None:
    with op.batch_alter_table('billing_provider_events', schema=None) as batch_op:
        batch_op.alter_column('type',
               existing_type=sqlmodel.sql.sqltypes.AutoString(length=64),
               type_=sa.VARCHAR(length=80),
               existing_nullable=False)

