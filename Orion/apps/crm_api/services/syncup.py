"""Who may see and manage teams, Sync-up rooms and their meetings.

The rules live here, once, and every route asks these functions; the list
queries use `visible_rooms()` so a room someone can't open never reaches them
(not even as a calendar event).

    see a room     workspace admin · the room's creator · its members
                   (everyone in the team for a `team` room, the listed
                   people for a `members` room)
    manage a room  workspace admin · the room's creator · a lead of its team
    manage a team  `teams:write` · a lead of that team
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass

from sqlalchemy import Select, false, or_, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.team import SyncRoom, SyncRoomMember, TeamMember
from shared.auth_rbac.service import Principal
from shared.db.models.user import User


def is_admin(p: Principal) -> bool:
    return p.has_permission("workspace", "admin")


@dataclass(frozen=True, slots=True)
class Access:
    view: bool
    manage: bool


def decide(
    user_id: uuid.UUID,
    *,
    admin: bool,
    creator_id: uuid.UUID | None,
    members: set[uuid.UUID],
    leads: set[uuid.UUID],
) -> Access:
    """The room rule as a pure function (unit-tested on its own)."""
    manage = admin or user_id == creator_id or user_id in leads
    return Access(view=manage or user_id in members, manage=manage)


async def team_user_ids(
    db: AsyncSession, team_id: uuid.UUID, *, role: str | None = None
) -> set[uuid.UUID]:
    q = select(TeamMember.user_id).where(TeamMember.team_id == team_id)
    if role:
        q = q.where(TeamMember.role == role)
    return set((await db.execute(q)).scalars())


async def room_user_ids(db: AsyncSession, room: SyncRoom) -> set[uuid.UUID]:
    """Everyone with access to the room as a member (not counting admins)."""
    if room.access == "team" and room.team_id:
        return await team_user_ids(db, room.team_id)
    return set(
        (
            await db.execute(
                select(SyncRoomMember.user_id).where(SyncRoomMember.room_id == room.id)
            )
        ).scalars()
    )


async def room_access(db: AsyncSession, p: Principal, room: SyncRoom) -> Access:
    leads = await team_user_ids(db, room.team_id, role="lead") if room.team_id else set()
    return decide(
        p.user_id,
        admin=is_admin(p),
        creator_id=room.created_by,
        members=await room_user_ids(db, room),
        leads=leads,
    )


def visible_rooms(p: Principal) -> Select[tuple[uuid.UUID]]:
    """Ids of the rooms `p` can see, as a subquery (same rule as `decide`)."""
    in_team = select(TeamMember.team_id).where(TeamMember.user_id == p.user_id)
    listed = select(SyncRoomMember.room_id).where(SyncRoomMember.user_id == p.user_id)
    led = select(TeamMember.team_id).where(
        TeamMember.user_id == p.user_id, TeamMember.role == "lead"
    )
    return select(SyncRoom.id).where(
        SyncRoom.workspace_id == p.workspace_id,
        or_(
            true() if is_admin(p) else false(),
            SyncRoom.created_by == p.user_id,
            SyncRoom.team_id.in_(led),
            (SyncRoom.access == "team") & SyncRoom.team_id.in_(in_team),
            (SyncRoom.access == "members") & SyncRoom.id.in_(listed),
        ),
    )


async def workspace_users(
    db: AsyncSession, ws: uuid.UUID, ids: set[uuid.UUID]
) -> dict[uuid.UUID, User]:
    """The given ids that are active users of this workspace (others are dropped)."""
    if not ids:
        return {}
    rows = (
        await db.execute(
            select(User).where(User.workspace_id == ws, User.id.in_(ids), User.is_active.is_(True))
        )
    ).scalars()
    return {u.id: u for u in rows}


__all__ = [
    "Access",
    "decide",
    "is_admin",
    "room_access",
    "room_user_ids",
    "team_user_ids",
    "visible_rooms",
    "workspace_users",
]
