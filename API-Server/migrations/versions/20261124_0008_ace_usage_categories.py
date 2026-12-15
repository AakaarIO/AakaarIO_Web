"""ACE usage categories and absorbed internal retries on ace_invocations

Revision ID: 0008
Revises: 0007
Create Date: 2026-11-24

category      MODEL · TOOL · MEDIA · EXTERNAL · INFRA (INFRA is never in credits)
absorbed      an internal retry, recorded at full cost and not billed
retry_reason  why it was retried (output_format, boss_*_correction, bolt_correction)

Existing rows are model calls that were billed normally, so the defaults
(MODEL, not absorbed) describe them correctly. app/ace/migrate.py adds the
same columns on start for databases that don't run Alembic.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import sqlmodel


revision: str = '0008'
down_revision: Union[str, None] = '0007'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_COLUMNS = (
    sa.Column('category', sqlmodel.sql.sqltypes.AutoString(length=12), nullable=False, server_default='MODEL'),
    sa.Column('absorbed', sa.Boolean(), nullable=False, server_default=sa.false()),
    sa.Column('retry_reason', sqlmodel.sql.sqltypes.AutoString(length=48), nullable=False, server_default=''),
)


def upgrade() -> None:
    have = {c["name"] for c in sa.inspect(op.get_bind()).get_columns('ace_invocations')}
    with op.batch_alter_table('ace_invocations') as b:
        for column in _COLUMNS:
            if column.name not in have:
                b.add_column(column.copy())


def downgrade() -> None:
    with op.batch_alter_table('ace_invocations') as b:
        for column in reversed(_COLUMNS):
            b.drop_column(column.name)
