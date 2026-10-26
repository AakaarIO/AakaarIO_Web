"""Phase 11: KAGGLE connector type.

Adds one value to the existing `connector_type` enum so a DataSource can
point at a published Kaggle dataset.

Revision ID: 0008_kaggle_connector
Revises: 0007_api_keys_webhooks_logs
Create Date: 2026-09-25
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0008_kaggle_connector"
down_revision: str | None = "0007_api_keys_webhooks_logs"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # ALTER TYPE ... ADD VALUE cannot run inside a transaction block on
    # PostgreSQL < 12; every supported version here is 17, where it can —
    # but IF NOT EXISTS still makes a re-run safe.
    op.execute("ALTER TYPE connector_type ADD VALUE IF NOT EXISTS 'KAGGLE'")


def downgrade() -> None:
    # PostgreSQL cannot drop a value from an enum. Rebuilding the type would
    # mean rewriting every dependent column, so the reversal is deliberately
    # a no-op: an unused enum value is harmless, and any row actually using
    # it must be migrated by the operator first.
    pass
