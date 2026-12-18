"""Meeting attendance: who joined each meeting through ORION, when, and for how long.

Revision ID: 0031_meeting_attendance
Revises: 0030_people_ops
Create Date: 2026-12-24
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0031_meeting_attendance"
down_revision: str | None = "0030_people_ops"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "meeting_attendance",
        sa.Column("event_id", sa.UUID(), nullable=True),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("start_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("end_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("first_joined_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("left_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("join_count", sa.Integer(), server_default="1", nullable=False),
        sa.Column("seconds", sa.Integer(), server_default="0", nullable=False),
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("created_by", sa.UUID(), nullable=True),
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
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name=op.f("fk_meeting_attendance_created_by_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["event_id"],
            ["calendar_events.id"],
            name=op.f("fk_meeting_attendance_event_id_calendar_events"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_meeting_attendance_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            name=op.f("fk_meeting_attendance_workspace_id_workspaces"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_meeting_attendance")),
        sa.UniqueConstraint("event_id", "user_id", name="uq_meeting_attendance_event_user"),
    )
    op.create_index(
        op.f("ix_meeting_attendance_created_by"), "meeting_attendance", ["created_by"], unique=False
    )
    op.create_index(
        op.f("ix_meeting_attendance_event_id"), "meeting_attendance", ["event_id"], unique=False
    )
    op.create_index(
        op.f("ix_meeting_attendance_user_id"), "meeting_attendance", ["user_id"], unique=False
    )
    op.create_index(
        "ix_meeting_attendance_user_start",
        "meeting_attendance",
        ["user_id", "start_at"],
        unique=False,
    )
    op.create_index(
        op.f("ix_meeting_attendance_workspace_id"),
        "meeting_attendance",
        ["workspace_id"],
        unique=False,
    )
    op.create_table(
        "meeting_attendance_log",
        sa.Column("event_id", sa.UUID(), nullable=True),
        sa.Column("attendance_id", sa.UUID(), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("kind", sa.String(length=8), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("created_by", sa.UUID(), nullable=True),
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
        sa.CheckConstraint(
            "kind IN ('join', 'leave', 'timeout')", name=op.f("ck_meeting_attendance_log_kind")
        ),
        sa.ForeignKeyConstraint(
            ["attendance_id"],
            ["meeting_attendance.id"],
            name=op.f("fk_meeting_attendance_log_attendance_id_meeting_attendance"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name=op.f("fk_meeting_attendance_log_created_by_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["event_id"],
            ["calendar_events.id"],
            name=op.f("fk_meeting_attendance_log_event_id_calendar_events"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_meeting_attendance_log_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            name=op.f("fk_meeting_attendance_log_workspace_id_workspaces"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_meeting_attendance_log")),
    )
    op.create_index(
        op.f("ix_meeting_attendance_log_attendance_id"),
        "meeting_attendance_log",
        ["attendance_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_meeting_attendance_log_created_by"),
        "meeting_attendance_log",
        ["created_by"],
        unique=False,
    )
    op.create_index(
        op.f("ix_meeting_attendance_log_event_id"),
        "meeting_attendance_log",
        ["event_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_meeting_attendance_log_workspace_id"),
        "meeting_attendance_log",
        ["workspace_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_meeting_attendance_log_event_id"), table_name="meeting_attendance_log")
    op.drop_index(op.f("ix_meeting_attendance_log_created_by"), table_name="meeting_attendance_log")
    op.drop_index(
        op.f("ix_meeting_attendance_log_attendance_id"), table_name="meeting_attendance_log"
    )
    op.drop_table("meeting_attendance_log")
    op.drop_index(op.f("ix_meeting_attendance_workspace_id"), table_name="meeting_attendance")
    op.drop_index("ix_meeting_attendance_user_start", table_name="meeting_attendance")
    op.drop_index(op.f("ix_meeting_attendance_user_id"), table_name="meeting_attendance")
    op.drop_index(op.f("ix_meeting_attendance_event_id"), table_name="meeting_attendance")
    op.drop_index(op.f("ix_meeting_attendance_created_by"), table_name="meeting_attendance")
    op.drop_table("meeting_attendance")
