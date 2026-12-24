"""Team access: an Owner or Admin picks, from a list, what a team may do.

    GET  /api/v1/teams/access/settings        the company's choices            Admin+
    PUT  /api/v1/teams/access/settings        change them                      Admin+
    GET  /api/v1/teams/{id}/access            the list, and what this team has Admin+
    PUT  /api/v1/teams/{id}/access            replace what this team has       Admin+
    GET  /api/v1/access/people/{id}/items     one person: each item and where it comes from
    PUT  /api/v1/access/people/{id}/items     give or block items for that one person

The list and what each item allows: shared/aegis/team_access.py. What it all
adds up to for a person: shared/aegis/pdp.py, on their next request.
"""

from __future__ import annotations

import uuid
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.team import Team, TeamMember
from shared.aegis import team_access
from shared.audit.service import AuditService
from shared.auth_rbac import levels
from shared.auth_rbac.repository import RoleRepository
from shared.auth_rbac.service import AuthService, Principal
from shared.db.models.aegis import TeamAccess
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/teams", tags=["teams"])
people_router = APIRouter(prefix="/api/v1/access", tags=["access"])
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
AdminUp = Annotated[Principal, Depends(levels.require_level(levels.ADMIN))]


class GrantIn(BaseModel):
    item: str = Field(max_length=40)
    applies_to: Literal["members", "leads"] = "members"


class PersonIn(BaseModel):
    user_id: uuid.UUID
    item: str = Field(max_length=40)
    #: grant: this person gets it too; exclude: this person doesn't, the team still does
    effect: Literal["grant", "exclude"] = "grant"


class AccessIn(BaseModel):
    grants: list[GrantIn] = Field(default_factory=list, max_length=len(team_access.ITEMS) * 2)
    people: list[PersonIn] = Field(default_factory=list, max_length=500)


class SettingsIn(BaseModel):
    #: The GitHub page only for teams given it (below Admin).
    github_by_team: bool = False


def _catalog(p: Principal) -> list[dict[str, Any]]:
    return [
        {"id": i.id, "group": i.group, "label": i.label, "description": i.description, "needs": list(i.needs),
         # an Admin can't hand out what they don't hold themselves
         "grantable": i.grants <= p.permissions}
        for i in team_access.ITEMS
    ]  # fmt: skip


async def _team(db: AsyncSession, p: Principal, team_id: uuid.UUID) -> Team:
    team = await db.get(Team, team_id)
    if team is None or team.workspace_id != p.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Team not found")
    return team


async def _out(db: AsyncSession, p: Principal, team: Team) -> dict[str, Any]:
    rows = list((await db.execute(select(TeamAccess).where(TeamAccess.team_id == team.id))).scalars())
    return {
        "team_id": str(team.id),
        "items": _catalog(p),
        "grants": sorted(
            ({"item": r.item, "applies_to": r.applies_to} for r in rows if r.applies_to != "person"),
            key=lambda g: g["item"],
        ),
        "people": sorted(
            ({"user_id": str(r.user_id), "item": r.item, "effect": r.effect} for r in rows if r.applies_to == "person"),
            key=lambda g: (g["user_id"], g["item"]),
        ),
        "github_by_team": await team_access.github_by_team(db, p.workspace_id),
    }


@router.get("/access/settings")
async def settings(db: Db, p: AdminUp) -> dict[str, Any]:
    return {"github_by_team": await team_access.github_by_team(db, p.workspace_id)}


@router.put("/access/settings")
async def change_settings(payload: SettingsIn, db: Db, p: AdminUp) -> dict[str, Any]:
    w = await db.get(Workspace, p.workspace_id)
    assert w is not None
    before = dict(w.access_settings or {})
    w.access_settings = {**before, "github_by_team": payload.github_by_team}
    await AuditService(db, p.workspace_id).record(
        action="access.settings_changed", entity_type="workspace", entity_id=w.id, actor_id=p.user_id,
        before=before, after=w.access_settings,
    )  # fmt: skip
    await db.commit()
    return {"github_by_team": payload.github_by_team}


@router.get("/{team_id}/access")
async def team_access_of(team_id: uuid.UUID, db: Db, p: AdminUp) -> dict[str, Any]:
    return await _out(db, p, await _team(db, p, team_id))


@router.put("/{team_id}/access")
async def set_team_access(team_id: uuid.UUID, payload: AccessIn, db: Db, p: AdminUp) -> dict[str, Any]:
    team = await _team(db, p, team_id)
    named = {g.item for g in payload.grants} | {x.item for x in payload.people}
    unknown = sorted(named - set(team_access.BY_ID))
    if unknown:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Not on the list: {', '.join(unknown)}")
    given = {g.item for g in payload.grants} | {x.item for x in payload.people if x.effect == "grant"}
    too_much = [i for i in team_access.with_needs(given) if not team_access.BY_ID[i].grants <= p.permissions]
    if too_much:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            f"You can't give what you don't have: {', '.join(team_access.BY_ID[i].label for i in sorted(too_much))}",
        )
    members = set((await db.execute(select(TeamMember.user_id).where(TeamMember.team_id == team.id))).scalars())
    outsiders = {x.user_id for x in payload.people} - members
    if outsiders:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Only people in this team can be listed")
    before = await _out(db, p, team)
    await db.execute(delete(TeamAccess).where(TeamAccess.team_id == team.id))
    seen: set[tuple[str, str]] = set()
    for g in payload.grants:
        if (g.item, g.applies_to) in seen or (g.item, "members") in seen:
            continue
        seen.add((g.item, g.applies_to))
        db.add(TeamAccess(workspace_id=p.workspace_id, created_by=p.user_id, team_id=team.id,
                          item=g.item, applies_to=g.applies_to, effect="grant"))  # fmt: skip
    for x in {(x.user_id, x.item): x for x in payload.people}.values():
        db.add(TeamAccess(workspace_id=p.workspace_id, created_by=p.user_id, team_id=team.id,
                          item=x.item, applies_to="person", user_id=x.user_id, effect=x.effect))  # fmt: skip
    await db.flush()
    after = await _out(db, p, team)
    await AuditService(db, p.workspace_id).record(
        action="team.access_changed", entity_type="team", entity_id=team.id, actor_id=p.user_id,
        before={"grants": before["grants"], "people": before["people"]},
        after={"grants": after["grants"], "people": after["people"]},
    )  # fmt: skip
    await db.commit()
    return after


# ── one person, across the company (the People list) ─────────────────────
class PersonItemsIn(BaseModel):
    #: given to them directly, without a team
    give: list[str] = Field(default_factory=list, max_length=len(team_access.ITEMS))
    #: taken away whatever their teams give (not what their level gives)
    block: list[str] = Field(default_factory=list, max_length=len(team_access.ITEMS))


async def _person(db: AsyncSession, p: Principal, user_id: uuid.UUID) -> User:
    who = await db.get(User, user_id)
    if who is None or who.workspace_id != p.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Person not found")
    if who.id != p.user_id and not levels.can_manage(p, who):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only change access for people below you")
    return who


async def _person_out(db: AsyncSession, p: Principal, who: User) -> dict[str, Any]:
    role = await RoleRepository(db, p.workspace_id).permission_codes_for_user(who.id)
    level_codes = set(role)
    if who.level < levels.ADMIN and await team_access.github_by_team(db, p.workspace_id):
        level_codes -= team_access.GITHUB
    held = await team_access.items_for(db, p.workspace_id, who.id, blocks=False)  # where each would come from
    direct = list((await db.execute(
        select(TeamAccess).where(TeamAccess.workspace_id == p.workspace_id, TeamAccess.team_id.is_(None), TeamAccess.user_id == who.id)
    )).scalars())  # fmt: skip
    given = {r.item for r in direct if r.effect == "grant"}
    blocked = {r.item for r in direct if r.effect == "exclude"}
    team_ids = {t for src in held.values() for t in src if t is not None}
    names = dict((await db.execute(select(Team.id, Team.name).where(Team.id.in_(team_ids)))).tuples().all()) if team_ids else {}
    now = await AuthService(db, p.workspace_id).load_principal(who.id)  # with denies, as of now
    has = now.permissions if now else frozenset()
    return {
        "user_id": str(who.id),
        "items": [
            {**c,
             "from_level": team_access.BY_ID[c["id"]].grants <= level_codes,
             "teams": sorted(names[t] for t in held.get(c["id"], set()) if t is not None and t in names),
             "given": c["id"] in given, "blocked": c["id"] in blocked,
             # comes with something given to them directly (what that item needs)
             "with_given": c["id"] not in given and None in held.get(c["id"], set()),
             "has": team_access.BY_ID[c["id"]].grants <= has}
            for c in _catalog(p)
        ],
    }  # fmt: skip


@people_router.get("/people/{user_id}/items")
async def person_items(user_id: uuid.UUID, db: Db, p: AdminUp) -> dict[str, Any]:
    return await _person_out(db, p, await _person(db, p, user_id))


@people_router.put("/people/{user_id}/items")
async def set_person_items(user_id: uuid.UUID, payload: PersonItemsIn, db: Db, p: AdminUp) -> dict[str, Any]:
    who = await _person(db, p, user_id)
    unknown = sorted((set(payload.give) | set(payload.block)) - set(team_access.BY_ID))
    if unknown:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Not on the list: {', '.join(unknown)}")
    if set(payload.give) & set(payload.block):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "An item can't be given and blocked at once")
    too_much = [i for i in team_access.with_needs(set(payload.give)) if not team_access.BY_ID[i].grants <= p.permissions]
    if too_much:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            f"You can't give what you don't have: {', '.join(team_access.BY_ID[i].label for i in sorted(too_much))}",
        )
    mine = (TeamAccess.workspace_id == p.workspace_id) & TeamAccess.team_id.is_(None) & (TeamAccess.user_id == who.id)
    before = sorted((r.item, r.effect) for r in (await db.execute(select(TeamAccess).where(mine))).scalars())
    await db.execute(delete(TeamAccess).where(mine))
    for item, effect in [*((i, "grant") for i in dict.fromkeys(payload.give)), *((i, "exclude") for i in dict.fromkeys(payload.block))]:
        db.add(TeamAccess(workspace_id=p.workspace_id, created_by=p.user_id, team_id=None, item=item,
                          applies_to="person", user_id=who.id, effect=effect))  # fmt: skip
    await db.flush()
    await AuditService(db, p.workspace_id).record(
        action="person.access_changed", entity_type="user", entity_id=who.id, actor_id=p.user_id,
        before={"items": before},
        after={"give": sorted(set(payload.give)), "block": sorted(set(payload.block))},
    )  # fmt: skip
    out = await _person_out(db, p, who)
    await db.commit()
    return out


__all__ = ["people_router", "router"]
