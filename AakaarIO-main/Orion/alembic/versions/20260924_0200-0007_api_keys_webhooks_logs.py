"""Phase 9: api_keys, webhook_subscriptions, log_entries.

Revision ID: 0007_api_keys_webhooks_logs
Revises: 0006_cdc_checkpoints
Create Date: 2026-09-24
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0007_api_keys_webhooks_logs"
down_revision: str | None = "0006_cdc_checkpoints"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

API_KEY_SCOPE = postgresql.ENUM(
    "READ", "WRITE", "DELETE", "ADMIN", name="api_key_scope", create_type=False
)
LOG_LEVEL = postgresql.ENUM(
    "DEBUG", "INFO", "WARNING", "ERROR", name="log_level", create_type=False
)


def _id_col() -> sa.Column:
    return sa.Column(
        "id",
        postgresql.UUID(as_uuid=True),
        server_default=sa.text("gen_random_uuid()"),
        nullable=False,
    )


def _base_cols() -> list[sa.Column]:
    return [
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    ]


def _fk_workspace(table: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["workspace_id"],
        ["workspaces.id"],
        name=f"fk_{table}_workspace_id_workspaces",
        ondelete="CASCADE",
    )


def _fk_created_by(table: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["created_by"], ["users.id"], name=f"fk_{table}_created_by_users", ondelete="SET NULL"
    )


def upgrade() -> None:
    # ── api_keys ─────────────────────────────────────────────────────────
    API_KEY_SCOPE.create(op.get_bind(), checkfirst=True)
    op.create_table(
        "api_keys",
        _id_col(),
        *_base_cols(),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("key_prefix", sa.String(length=16), nullable=False),
        sa.Column("hashed_key", sa.String(length=64), nullable=False),
        sa.Column("scope", API_KEY_SCOPE, nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("rate_limit_per_minute", sa.Integer(), server_default="60", nullable=False),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_api_keys"),
        _fk_workspace("api_keys"),
        _fk_created_by("api_keys"),
        sa.UniqueConstraint("hashed_key", name="uq_api_keys_hashed_key"),
    )
    op.create_index("ix_api_keys_workspace_id", "api_keys", ["workspace_id"])
    op.create_index("ix_api_keys_created_by", "api_keys", ["created_by"])
    op.create_index("ix_api_keys_key_prefix", "api_keys", ["key_prefix"])
    op.create_index("ix_api_keys_hashed_key", "api_keys", ["hashed_key"])

    # ── webhook_subscriptions ────────────────────────────────────────────
    op.create_table(
        "webhook_subscriptions",
        _id_col(),
        *_base_cols(),
        sa.Column("url", sa.String(length=2000), nullable=False),
        sa.Column(
            "event_types",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default="[]",
            nullable=False,
        ),
        sa.Column("secret", sa.String(length=200), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column(
            "metadata", postgresql.JSONB(astext_type=sa.Text()), server_default="{}", nullable=False
        ),
        sa.PrimaryKeyConstraint("id", name="pk_webhook_subscriptions"),
        _fk_workspace("webhook_subscriptions"),
        _fk_created_by("webhook_subscriptions"),
    )
    op.create_index(
        "ix_webhook_subscriptions_workspace_id", "webhook_subscriptions", ["workspace_id"]
    )
    op.create_index("ix_webhook_subscriptions_created_by", "webhook_subscriptions", ["created_by"])

    # ── log_entries ──────────────────────────────────────────────────────
    LOG_LEVEL.create(op.get_bind(), checkfirst=True)
    op.create_table(
        "log_entries",
        _id_col(),
        *_base_cols(),
        sa.Column("level", LOG_LEVEL, nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("run_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("pipeline_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("node_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("source", sa.String(length=100), nullable=False),
        sa.Column(
            "context", postgresql.JSONB(astext_type=sa.Text()), server_default="{}", nullable=False
        ),
        sa.PrimaryKeyConstraint("id", name="pk_log_entries"),
        _fk_workspace("log_entries"),
        _fk_created_by("log_entries"),
        sa.ForeignKeyConstraint(
            ["run_id"], ["runs.id"], name="fk_log_entries_run_id_runs", ondelete="SET NULL"
        ),
    )
    op.create_index("ix_log_entries_workspace_id", "log_entries", ["workspace_id"])
    op.create_index("ix_log_entries_created_by", "log_entries", ["created_by"])
    op.create_index("ix_log_entries_run_id", "log_entries", ["run_id"])
    op.create_index("ix_log_entries_level_created_at", "log_entries", ["level", "created_at"])


def downgrade() -> None:
    op.drop_table("log_entries")
    LOG_LEVEL.drop(op.get_bind(), checkfirst=True)
    op.drop_table("webhook_subscriptions")
    op.drop_table("api_keys")
    API_KEY_SCOPE.drop(op.get_bind(), checkfirst=True)
