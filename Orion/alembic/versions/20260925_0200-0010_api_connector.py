"""Phase 11: API connector type.

A DataSource can point at a JSON REST endpoint, authenticated with an API
key — the path for open-data publishers (data.gov, the UN, the World Bank)
and for any SaaS that speaks JSON.

Revision ID: 0010_api_connector
Revises: 0009_http_connector
Create Date: 2026-09-25
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0010_api_connector"
down_revision: str | None = "0009_http_connector"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("ALTER TYPE connector_type ADD VALUE IF NOT EXISTS 'API'")


def downgrade() -> None:
    # PostgreSQL cannot drop an enum value; see 0008 for the reasoning.
    pass
