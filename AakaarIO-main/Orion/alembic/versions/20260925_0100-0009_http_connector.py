"""Phase 11: HTTP connector type.

A DataSource can point at any CSV reachable over a URL — the credential-free
path for public datasets.

Revision ID: 0009_http_connector
Revises: 0008_kaggle_connector
Create Date: 2026-09-25
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0009_http_connector"
down_revision: str | None = "0008_kaggle_connector"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("ALTER TYPE connector_type ADD VALUE IF NOT EXISTS 'HTTP'")


def downgrade() -> None:
    # PostgreSQL cannot drop an enum value; see 0008 for the reasoning.
    pass
