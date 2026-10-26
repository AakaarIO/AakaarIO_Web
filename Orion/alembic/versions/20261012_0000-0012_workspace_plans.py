"""ORION plans on workspaces (entitlements from AakaarIO billing).

Revision ID: 0012_workspace_plans
Revises: 0011_aakaario_integration
Create Date: 2026-10-12
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0012_workspace_plans"
down_revision: str | None = "0011_aakaario_integration"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("workspaces", sa.Column("plan", sa.String(32), nullable=True))
    op.add_column("workspaces", sa.Column("plan_expires_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column(
        "workspaces",
        sa.Column("entitlements", postgresql.JSONB(), server_default="{}", nullable=False),
    )


def downgrade() -> None:
    op.drop_column("workspaces", "entitlements")
    op.drop_column("workspaces", "plan_expires_at")
    op.drop_column("workspaces", "plan")
