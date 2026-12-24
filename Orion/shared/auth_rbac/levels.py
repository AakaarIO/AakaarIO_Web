"""The access hierarchy: five levels, and who can reach whom.

    5 Owner · 4 Admin · 3 Manager · 2 Team Lead · 1 Employee

Permissions (`resource:action`, via roles) still decide *what* someone may do.
The level decides *how far* that goes:

* You can only manage people below your own level. An Owner can manage anyone.
* A Manager reaches their reporting line only (`users.manager_id`, followed
  downwards), never another manager's people. Team membership deliberately
  does not widen this: a team's lead can edit its members, so it would let
  someone extend their own reach.

Each level has one system role holding its permissions. Changing someone's
level swaps that role; any other role an admin gave them is kept.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable, Coroutine, Iterable
from typing import Annotated, Any

from fastapi import Depends, HTTPException, status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from shared.auth_rbac.dependencies import get_current_principal
from shared.auth_rbac.permissions import sync_catalog
from shared.auth_rbac.repository import RoleRepository
from shared.auth_rbac.service import Principal
from shared.db.models.rbac import Permission, Role, RolePermission, UserRole
from shared.db.models.user import User

OWNER, ADMIN, MANAGER, TEAM_LEAD, EMPLOYEE = 5, 4, 3, 2, 1
LEVEL_NAMES = {
    OWNER: "Owner",
    ADMIN: "Admin",
    MANAGER: "Manager",
    TEAM_LEAD: "Team Lead",
    EMPLOYEE: "Employee",
}

#: Owner and Admin share the full-catalog role that SSO and bootstrap create;
#: what separates them (managing admins, company settings) is their level.
FULL_ACCESS_ROLE = "admin"
_STAFF = frozenset(
    "leads:read leads:write contacts:read contacts:write companies:read companies:write "
    "deals:read deals:write tasks:read tasks:write pipeline_stages:read teams:read "
    "syncup:read github:read github:report".split()
)
_LEAD = _STAFF | {"syncup:write", "analytics:read"}
_MANAGER = _LEAD | {
    "automations:read",
    "workspace:read",
    "runs:read",
    "sources:read",
    "pipelines:read",
    "semantic:read",
    "aegis:read",
}
#: level -> (role name, permissions); None means the whole catalog.
LEVEL_ROLES: dict[int, tuple[str, frozenset[str] | None]] = {
    OWNER: (FULL_ACCESS_ROLE, None),
    ADMIN: (FULL_ACCESS_ROLE, None),
    MANAGER: ("manager", _MANAGER),
    TEAM_LEAD: ("team-lead", _LEAD),
    EMPLOYEE: ("employee", _STAFF),
}


def can_manage(actor: Principal, target: User) -> bool:
    """May `actor` change this person's access?"""
    if target.workspace_id != actor.workspace_id:
        return False
    return actor.level == OWNER or (actor.level >= ADMIN and actor.level > target.level)


def grantable_levels(actor: Principal) -> tuple[int, ...]:
    """Levels `actor` may give someone. Only an Owner can grant their own level."""
    return {
        OWNER: (OWNER, ADMIN, MANAGER, TEAM_LEAD, EMPLOYEE),
        ADMIN: (MANAGER, TEAM_LEAD, EMPLOYEE),
        MANAGER: (EMPLOYEE,),
    }.get(actor.level, ())


async def reporting_line(
    db: AsyncSession, workspace_id: uuid.UUID, user_id: uuid.UUID
) -> set[uuid.UUID]:
    """Everyone below `user_id`, at any depth, without `user_id` themselves."""
    line = (
        select(User.id)
        .where(User.workspace_id == workspace_id, User.manager_id == user_id)
        .cte("line", recursive=True)
    )
    below = aliased(User)
    line = line.union(  # UNION, not UNION ALL: a cycle could never loop forever
        select(below.id).where(below.workspace_id == workspace_id, below.manager_id == line.c.id)
    )
    return set((await db.execute(select(line.c.id))).scalars()) - {user_id}


async def reach(db: AsyncSession, actor: Principal) -> set[uuid.UUID] | None:
    """The people whose details `actor` may see. None means the whole workspace."""
    if actor.level >= ADMIN:
        return None
    if actor.level == MANAGER:
        line = await reporting_line(db, actor.workspace_id, actor.user_id)
        return line | await department_members(db, actor) | {actor.user_id}
    return {actor.user_id}


async def department_members(db: AsyncSession, actor: Principal) -> set[uuid.UUID]:
    """AEGIS: people on the teams of the departments `actor` manages."""
    from apps.crm_api.models.team import Team, TeamMember
    from shared.db.models.aegis import DepartmentManager

    rows = await db.execute(
        select(TeamMember.user_id)
        .join(Team, Team.id == TeamMember.team_id)
        .join(DepartmentManager, DepartmentManager.department_id == Team.department_id)
        .where(
            DepartmentManager.user_id == actor.user_id,
            DepartmentManager.workspace_id == actor.workspace_id,
            Team.workspace_id == actor.workspace_id,
        )
    )
    return set(rows.scalars())


async def _level_role(db: AsyncSession, workspace_id: uuid.UUID, level: int) -> Role:
    """The level's system role, created and topped up on use."""
    name, wanted = LEVEL_ROLES[level]
    roles = RoleRepository(db, workspace_id)
    role = await roles.get_by_name(name) or await roles.create(
        name=name, description=f"{LEVEL_NAMES[level]} level"
    )
    catalog = set(await sync_catalog(db))
    ids = {p.code: p.id for p in (await db.execute(select(Permission))).scalars()}
    held = set(
        (
            await db.execute(
                select(RolePermission.permission_id).where(RolePermission.role_id == role.id)
            )
        ).scalars()
    )
    for code in sorted(catalog if wanted is None else wanted):
        if ids[code] not in held:
            db.add(RolePermission(role_id=role.id, permission_id=ids[code]))
    await db.flush()
    return role


async def _admin_role_ids(db: AsyncSession, workspace_id: uuid.UUID) -> set[uuid.UUID]:
    rows = await db.execute(
        select(Role.id)
        .join(RolePermission, RolePermission.role_id == Role.id)
        .join(Permission, Permission.id == RolePermission.permission_id)
        .where(
            Role.workspace_id == workspace_id,
            Permission.resource == "workspace",
            Permission.action == "admin",
        )
    )
    return set(rows.scalars())


async def apply_level(db: AsyncSession, user: User, level: int) -> None:
    """Set the level and swap the role that goes with it. Callers authorise first."""
    role = await _level_role(db, user.workspace_id, level)
    system = {name for name, _ in LEVEL_ROLES.values()}
    drop = set(
        (
            await db.execute(
                select(Role.id).where(Role.workspace_id == user.workspace_id, Role.name.in_(system))
            )
        ).scalars()
    )
    if level < ADMIN:  # a custom role must not keep admin rights alive after a demotion
        drop |= await _admin_role_ids(db, user.workspace_id)
    drop.discard(role.id)
    await db.execute(
        delete(UserRole).where(UserRole.user_id == user.id, UserRole.role_id.in_(drop))
    )
    held = await db.execute(
        select(UserRole).where(UserRole.user_id == user.id, UserRole.role_id == role.id)
    )
    if held.scalar_one_or_none() is None:
        db.add(UserRole(user_id=user.id, role_id=role.id))
    user.level = level
    await db.flush()


def require_level(minimum: int) -> Callable[[Principal], Coroutine[Any, Any, Principal]]:
    """A dependency asserting the caller is at `minimum` level or above."""

    async def _dependency(
        principal: Annotated[Principal, Depends(get_current_principal)],
    ) -> Principal:
        if principal.level < minimum:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN, f"This needs {LEVEL_NAMES[minimum]} access or higher"
            )
        return principal

    return _dependency


def names(levels: Iterable[int]) -> list[dict[str, Any]]:
    return [{"level": n, "name": LEVEL_NAMES[n]} for n in levels]


__all__ = [
    "ADMIN",
    "EMPLOYEE",
    "LEVEL_NAMES",
    "MANAGER",
    "OWNER",
    "TEAM_LEAD",
    "apply_level",
    "can_manage",
    "department_members",
    "grantable_levels",
    "names",
    "reach",
    "reporting_line",
    "require_level",
]
