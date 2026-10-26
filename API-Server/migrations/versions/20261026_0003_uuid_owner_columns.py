"""uuid owner columns

Revision ID: 0003
Revises: 0002
Create Date: 2026-10-26 21:52:49.958497
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import sqlmodel


revision: str = '0003'
down_revision: Union[str, None] = '0002'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_ = sqlmodel


def upgrade() -> None:
    # Only SQLite databases made before migrations have text owner columns: on
    # Postgres those tables could never be created, and the baseline makes them UUID.
    if op.get_bind().dialect.name != "sqlite":
        return
    with op.batch_alter_table('prompts', schema=None) as batch_op:
        batch_op.alter_column('owner',
               existing_type=sa.VARCHAR(),
               type_=sa.Uuid(),
               existing_nullable=False)

    with op.batch_alter_table('token', schema=None) as batch_op:
        batch_op.alter_column('owner',
               existing_type=sa.VARCHAR(),
               type_=sa.Uuid(),
               existing_nullable=False)



def downgrade() -> None:
    if op.get_bind().dialect.name != "sqlite":
        return
    with op.batch_alter_table('token', schema=None) as batch_op:
        batch_op.alter_column('owner',
               existing_type=sa.Uuid(),
               type_=sa.VARCHAR(),
               existing_nullable=False)

    with op.batch_alter_table('prompts', schema=None) as batch_op:
        batch_op.alter_column('owner',
               existing_type=sa.Uuid(),
               type_=sa.VARCHAR(),
               existing_nullable=False)

