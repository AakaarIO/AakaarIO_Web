"""Encrypt two-step verification secrets at rest

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-15

user.twoFA_secret held the base32 secret in plain text, so a copy of the
database was enough to generate anyone's codes. It now holds a sealed value
(app/core/totp_secret.py), which needs a wider column. Existing secrets are
sealed here; reading still accepts an unsealed one, so nothing breaks if this
runs without a key (it then leaves them for a later run).
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0009'
down_revision: Union[str, None] = '0008'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    from app.core.totp_secret import PREFIX, TotpSecretError, seal

    with op.batch_alter_table("user") as b:
        b.alter_column("twoFA_secret", type_=sa.String(255), existing_nullable=True)

    bind = op.get_bind()
    rows = bind.execute(sa.text('SELECT email, "twoFA_secret" FROM "user" WHERE "twoFA_secret" IS NOT NULL')).all()
    try:
        for email, secret in rows:
            if not secret.startswith(PREFIX):
                bind.execute(
                    sa.text('UPDATE "user" SET "twoFA_secret" = :v WHERE email = :e'),
                    {"v": seal(secret), "e": email},
                )
    except TotpSecretError:
        pass  # no key in this environment: secrets stay readable, sealed on a later run


def downgrade() -> None:
    from app.core.totp_secret import reveal

    bind = op.get_bind()
    rows = bind.execute(sa.text('SELECT email, "twoFA_secret" FROM "user" WHERE "twoFA_secret" IS NOT NULL')).all()
    for email, stored in rows:
        bind.execute(
            sa.text('UPDATE "user" SET "twoFA_secret" = :v WHERE email = :e'),
            {"v": reveal(stored), "e": email},
        )
    with op.batch_alter_table("user") as b:
        b.alter_column("twoFA_secret", type_=sa.String(32), existing_nullable=True)
