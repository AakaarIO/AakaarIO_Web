"""Teams and Sync-up rooms.

A workspace (the company) has any number of teams; each team has members,
some of them leads. A Sync-up room is a place for a group's meetings. Its
access is either

* ``team``    — everyone currently in the room's team (follows the team), or
* ``members`` — exactly the people listed on the room.

Meetings in a room are calendar events carrying ``room_id`` (see
``CalendarEvent``), so they appear on the calendar, get a Google Meet link and
email invites like any other event — but only people with access to the room
can see them.
"""

from __future__ import annotations

import uuid

from sqlalchemy import CheckConstraint, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class Team(WorkspaceEntity):
    __tablename__ = "teams"
    __table_args__ = (UniqueConstraint("workspace_id", "name", name="uq_teams_workspace_id_name"),)

    name: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    # AEGIS: the department this team sits in, which sets its Manager's scope
    department_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("departments.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )


class TeamMember(WorkspaceEntity):
    __tablename__ = "team_members"
    __table_args__ = (
        UniqueConstraint("team_id", "user_id", name="uq_team_members_team_id_user_id"),
        CheckConstraint("role IN ('lead', 'member')", name="role"),
    )

    team_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("teams.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    role: Mapped[str] = mapped_column(String(16), nullable=False, server_default="member")


class SyncRoom(WorkspaceEntity):
    __tablename__ = "sync_rooms"
    __table_args__ = (
        UniqueConstraint("workspace_id", "name", name="uq_sync_rooms_workspace_id_name"),
        CheckConstraint("access IN ('team', 'members')", name="access"),
        CheckConstraint("access <> 'team' OR team_id IS NOT NULL", name="team_access_needs_team"),
    )

    name: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    team_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("teams.id", ondelete="CASCADE"), nullable=True, index=True
    )
    access: Mapped[str] = mapped_column(String(16), nullable=False, server_default="members")


class SyncRoomMember(WorkspaceEntity):
    __tablename__ = "sync_room_members"
    __table_args__ = (
        UniqueConstraint("room_id", "user_id", name="uq_sync_room_members_room_id_user_id"),
    )

    room_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("sync_rooms.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )


__all__ = ["SyncRoom", "SyncRoomMember", "Team", "TeamMember"]
