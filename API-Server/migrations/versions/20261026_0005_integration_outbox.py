"""integration outbox

Revision ID: 0005
Revises: 0004
Create Date: 2026-10-26 22:11:26.499995
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import sqlmodel


revision: str = '0005'
down_revision: Union[str, None] = '0004'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_ = sqlmodel


def upgrade() -> None:
    # A database made by create_all from newer models already has the table.
    if sa.inspect(op.get_bind()).has_table('integration_outbox'):
        return
    op.create_table('integration_outbox',
    sa.Column('id', sa.BigInteger().with_variant(sa.Integer(), 'sqlite'), autoincrement=True, nullable=False),
    sa.Column('event_id', sa.Uuid(), nullable=False),
    sa.Column('event_type', sqlmodel.sql.sqltypes.AutoString(length=64), nullable=False),
    sa.Column('tenant_key', sqlmodel.sql.sqltypes.AutoString(length=64), nullable=False),
    sa.Column('envelope', sa.JSON(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('sent_at', sa.DateTime(), nullable=True),
    sa.Column('attempts', sa.Integer(), nullable=False),
    sa.Column('last_error', sqlmodel.sql.sqltypes.AutoString(length=500), nullable=True),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('integration_outbox', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_integration_outbox_event_id'), ['event_id'], unique=True)
        batch_op.create_index(batch_op.f('ix_integration_outbox_event_type'), ['event_type'], unique=False)
        batch_op.create_index(batch_op.f('ix_integration_outbox_sent_at'), ['sent_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_integration_outbox_tenant_key'), ['tenant_key'], unique=False)
        batch_op.create_index('ix_integration_outbox_unsent', ['id'], unique=False, postgresql_where='sent_at IS NULL')



def downgrade() -> None:
    with op.batch_alter_table('integration_outbox', schema=None) as batch_op:
        batch_op.drop_index('ix_integration_outbox_unsent', postgresql_where='sent_at IS NULL')
        batch_op.drop_index(batch_op.f('ix_integration_outbox_tenant_key'))
        batch_op.drop_index(batch_op.f('ix_integration_outbox_sent_at'))
        batch_op.drop_index(batch_op.f('ix_integration_outbox_event_type'))
        batch_op.drop_index(batch_op.f('ix_integration_outbox_event_id'))

    op.drop_table('integration_outbox')
