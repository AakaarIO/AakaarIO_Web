"""Tables of the Site Host engine (app/sitehost, /api/v1/app/sitehost).

Upstream creates these with create_all at boot; here Alembic owns the schema,
so this revision creates any missing sitehost_* tables. Columns added by newer
engine versions are still filled in by app.sitehost.models.migrate at startup.

Revision ID: 0007
Revises: 0006
Create Date: 2026-10-13
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0007"
down_revision: Union[str, None] = "0006"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _tables():
    from sqlmodel import SQLModel

    import app.sitehost.models  # noqa: F401 - registers sitehost_* tables

    return [t for name, t in SQLModel.metadata.tables.items() if name.startswith("sitehost_")]


def upgrade() -> None:
    from sqlmodel import SQLModel

    SQLModel.metadata.create_all(op.get_bind(), tables=_tables())


def downgrade() -> None:
    from sqlmodel import SQLModel

    SQLModel.metadata.drop_all(op.get_bind(), tables=_tables())
