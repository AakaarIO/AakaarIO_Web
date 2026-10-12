"""Tables of the single-host Docker deployer (app/deployer, /api/v1/app/deployer).

Its own `app.deployer.migrate` is additive and idempotent (create missing
deploy_* tables, make deploy_audit append-only); running it here keeps one
schema path (Alembic) for every environment instead of create_all at boot.

Revision ID: 0006
Revises: 0005
Create Date: 2026-10-12
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0006"
down_revision: Union[str, None] = "0005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


class _ConnectionAsEngine:
    """app.deployer.migrate expects an Engine; give it Alembic's connection."""

    def __init__(self, connection):
        self._c = connection
        self.dialect = connection.dialect

    def begin(self):
        from contextlib import nullcontext

        return nullcontext(self._c)

    def __getattr__(self, name):
        return getattr(self._c, name)


def upgrade() -> None:
    from sqlmodel import SQLModel

    import app.deployer.models  # noqa: F401 - registers deploy_* tables
    from app.deployer.migrate import migrate

    bind = op.get_bind()
    tables = [t for name, t in SQLModel.metadata.tables.items() if name.startswith("deploy_")]
    SQLModel.metadata.create_all(bind, tables=tables)
    migrate(_ConnectionAsEngine(bind))


def downgrade() -> None:
    from sqlmodel import SQLModel

    import app.deployer.models  # noqa: F401

    bind = op.get_bind()
    tables = [t for name, t in SQLModel.metadata.tables.items() if name.startswith("deploy_")]
    SQLModel.metadata.drop_all(bind, tables=tables)
