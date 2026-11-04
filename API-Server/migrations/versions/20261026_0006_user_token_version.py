"""user.token_version; 2FA only for accounts that enrolled

Revision ID: 0006
Revises: 0005
Create Date: 2026-10-26

Session tokens now carry the account's token_version, so raising it signs the
account out everywhere. is_2FA_enabled used to default to true although no
account had ever enrolled an authenticator (there was no way to); now that
sign-in enforces it, every existing account starts with it off.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0006'
down_revision: Union[str, None] = '0005'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    cols = {c["name"] for c in sa.inspect(op.get_bind()).get_columns("user")}
    if "token_version" not in cols:
        with op.batch_alter_table("user") as b:
            b.add_column(sa.Column("token_version", sa.Integer(), nullable=False, server_default="0"))
    op.execute(sa.text('UPDATE "user" SET "is_2FA_enabled" = :f').bindparams(f=False))


def downgrade() -> None:
    with op.batch_alter_table("user") as b:
        b.drop_column("token_version")
