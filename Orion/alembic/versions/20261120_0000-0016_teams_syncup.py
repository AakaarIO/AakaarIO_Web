"""Teams, Sync-up rooms, and the room link on calendar events.

Revision ID: 0016_teams_syncup
Revises: 0015_calendar_events
Create Date: 2026-11-20
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0016_teams_syncup"
down_revision: str | None = "0015_calendar_events"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)


def _entity(table: str, *columns: sa.Column, constraints: tuple = ()) -> None:
    """A tenant-owned table: id, workspace_id, created_by, timestamps (rule 2)."""
    op.create_table(
        table,
        sa.Column("id", UUID, server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("workspace_id", UUID, nullable=False),
        sa.Column("created_by", UUID, nullable=True),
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
        *columns,
        sa.PrimaryKeyConstraint("id", name=f"pk_{table}"),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            name=f"fk_{table}_workspace_id_workspaces",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name=f"fk_{table}_created_by_users", ondelete="SET NULL"
        ),
        *constraints,
    )
    op.create_index(f"ix_{table}_workspace_id", table, ["workspace_id"])
    op.create_index(f"ix_{table}_created_by", table, ["created_by"])


def upgrade() -> None:
    _entity(
        "teams",
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        constraints=(
            sa.UniqueConstraint("workspace_id", "name", name="uq_teams_workspace_id_name"),
        ),
    )
    _entity(
        "team_members",
        sa.Column("team_id", UUID, nullable=False),
        sa.Column("user_id", UUID, nullable=False),
        sa.Column("role", sa.String(16), server_default="member", nullable=False),
        constraints=(
            sa.ForeignKeyConstraint(
                ["team_id"], ["teams.id"], name="fk_team_members_team_id_teams", ondelete="CASCADE"
            ),
            sa.ForeignKeyConstraint(
                ["user_id"], ["users.id"], name="fk_team_members_user_id_users", ondelete="CASCADE"
            ),
            sa.UniqueConstraint("team_id", "user_id", name="uq_team_members_team_id_user_id"),
            sa.CheckConstraint("role IN ('lead', 'member')", name="ck_team_members_role"),
        ),
    )
    op.create_index("ix_team_members_team_id", "team_members", ["team_id"])
    op.create_index("ix_team_members_user_id", "team_members", ["user_id"])

    _entity(
        "sync_rooms",
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("team_id", UUID, nullable=True),
        sa.Column("access", sa.String(16), server_default="members", nullable=False),
        constraints=(
            sa.ForeignKeyConstraint(
                ["team_id"], ["teams.id"], name="fk_sync_rooms_team_id_teams", ondelete="CASCADE"
            ),
            sa.UniqueConstraint("workspace_id", "name", name="uq_sync_rooms_workspace_id_name"),
            sa.CheckConstraint("access IN ('team', 'members')", name="ck_sync_rooms_access"),
            sa.CheckConstraint(
                "access <> 'team' OR team_id IS NOT NULL",
                name="ck_sync_rooms_team_access_needs_team",
            ),
        ),
    )
    op.create_index("ix_sync_rooms_team_id", "sync_rooms", ["team_id"])
    _entity(
        "sync_room_members",
        sa.Column("room_id", UUID, nullable=False),
        sa.Column("user_id", UUID, nullable=False),
        constraints=(
            sa.ForeignKeyConstraint(
                ["room_id"],
                ["sync_rooms.id"],
                name="fk_sync_room_members_room_id_sync_rooms",
                ondelete="CASCADE",
            ),
            sa.ForeignKeyConstraint(
                ["user_id"],
                ["users.id"],
                name="fk_sync_room_members_user_id_users",
                ondelete="CASCADE",
            ),
            sa.UniqueConstraint("room_id", "user_id", name="uq_sync_room_members_room_id_user_id"),
        ),
    )
    op.create_index("ix_sync_room_members_room_id", "sync_room_members", ["room_id"])
    op.create_index("ix_sync_room_members_user_id", "sync_room_members", ["user_id"])

    op.add_column("calendar_events", sa.Column("room_id", UUID, nullable=True))
    op.create_foreign_key(
        "fk_calendar_events_room_id_sync_rooms",
        "calendar_events",
        "sync_rooms",
        ["room_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index("ix_calendar_events_room_id", "calendar_events", ["room_id"])


def downgrade() -> None:
    op.drop_index("ix_calendar_events_room_id", table_name="calendar_events")
    op.drop_constraint(
        "fk_calendar_events_room_id_sync_rooms", "calendar_events", type_="foreignkey"
    )
    op.drop_column("calendar_events", "room_id")
    op.drop_table("sync_room_members")
    op.drop_table("sync_rooms")
    op.drop_table("team_members")
    op.drop_table("teams")
