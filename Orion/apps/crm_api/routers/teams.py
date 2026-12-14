"""Teams: the company's people, grouped.

All under /api/v1/teams:

    GET    ""                  every team with its members          teams:read
    GET    /people             workspace members, for pickers       teams:read
    POST   ""                  create a team (+ members, leads)     teams:write
    PATCH  /{id}               rename / describe                    teams:write or a lead
    PUT    /{id}/members       replace the member list              teams:write or a lead
    DELETE /{id}               delete (its rooms and meetings too)  teams:write

Member ids are checked against the caller's workspace: only active users of
the same workspace can be added, whatever the client sends.
"""

from __future__ import annotations

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.calendar_event import CalendarEvent
from apps.crm_api.models.team import SyncRoom, Team, TeamMember
from apps.crm_api.services import meetings
from apps.crm_api.services.syncup import team_user_ids, workspace_users
from apps.crm_api.services.work import reach_of
from shared.auth_rbac import levels
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.models.user import User
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/teams", tags=["teams"])
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
Read = Annotated[Principal, Depends(require_permission("teams", "read"))]
Write = Annotated[Principal, Depends(require_permission("teams", "write"))]
MAX_MEMBERS = 500


# ── schemas ───────────────────────────────────────────────────────────────
class MemberIn(BaseModel):
    user_id: uuid.UUID
    role: Literal["lead", "member"] = "member"


def _unique(members: list[MemberIn]) -> list[MemberIn]:
    seen: dict[uuid.UUID, MemberIn] = {}
    for m in members:  # the same person twice: the stronger role wins
        if m.user_id not in seen or m.role == "lead":
            seen[m.user_id] = m
    return list(seen.values())


class TeamIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=2000)
    members: list[MemberIn] = Field(default_factory=list, max_length=MAX_MEMBERS)

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = " ".join(v.split())
        if not v:
            raise ValueError("name can't be blank")
        return v

    @field_validator("members")
    @classmethod
    def _members(cls, v: list[MemberIn]) -> list[MemberIn]:
        return _unique(v)


class TeamPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=2000)

    @field_validator("name")
    @classmethod
    def _name(cls, v: str | None) -> str | None:
        if v is None:
            return v
        v = " ".join(v.split())
        if not v:
            raise ValueError("name can't be blank")
        return v


class MembersIn(BaseModel):
    members: list[MemberIn] = Field(max_length=MAX_MEMBERS)

    @field_validator("members")
    @classmethod
    def _members(cls, v: list[MemberIn]) -> list[MemberIn]:
        return _unique(v)


class PersonOut(BaseModel):
    id: uuid.UUID
    name: str
    email: str


class MemberOut(PersonOut):
    role: str
    level: int
    level_name: str
    # Whether the caller may open this person's performance.
    performance: bool


class ManagerOut(BaseModel):
    id: uuid.UUID
    name: str


class TeamOut(BaseModel):
    id: uuid.UUID
    name: str
    description: str | None
    members: list[MemberOut]
    #: The Managers (or above) these people report to, directly or through a lead.
    managers: list[ManagerOut]
    can_manage: bool
    # Whether the caller may see the team's tasks and sessions.
    can_see_work: bool


# ── helpers ───────────────────────────────────────────────────────────────
async def _get(db: AsyncSession, p: Principal, team_id: uuid.UUID) -> Team:
    team = await db.get(Team, team_id)
    if team is None or team.workspace_id != p.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Team not found")
    return team


async def _require_manage(db: AsyncSession, p: Principal, team: Team) -> None:
    if p.has_permission("teams", "write") or p.user_id in await team_user_ids(
        db, team.id, role="lead"
    ):
        return
    raise HTTPException(
        status.HTTP_403_FORBIDDEN, "Only a lead of this team or a team admin can change it"
    )


async def _check_people(db: AsyncSession, p: Principal, members: list[MemberIn]) -> None:
    """Every id must be an active user of this workspace. Runs before any write."""
    users = await workspace_users(db, p.workspace_id, {m.user_id for m in members})
    unknown = [str(m.user_id) for m in members if m.user_id not in users]
    if unknown:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            f"Not members of this workspace: {', '.join(unknown[:5])}",
        )


async def _set_members(db: AsyncSession, p: Principal, team: Team, members: list[MemberIn]) -> None:
    """Make the team's roster exactly `members` (already checked by _check_people)."""
    current = {
        tm.user_id: tm
        for tm in (
            await db.execute(select(TeamMember).where(TeamMember.team_id == team.id))
        ).scalars()
    }
    wanted = {m.user_id: m.role for m in members}
    for uid, tm in current.items():
        if uid not in wanted:
            await db.delete(tm)
        elif tm.role != wanted[uid]:
            tm.role = wanted[uid]
    for uid, role in wanted.items():
        if uid not in current:
            db.add(
                TeamMember(
                    workspace_id=p.workspace_id,
                    created_by=p.user_id,
                    team_id=team.id,
                    user_id=uid,
                    role=role,
                )
            )
    await db.flush()


def _managers(members: list[User], everyone: dict[uuid.UUID, User]) -> list[ManagerOut]:
    found: dict[uuid.UUID, User] = {}
    for person in members:
        who: User | None = person
        # Levels only go up along a reporting line, so this always ends.
        while who is not None and who.level < levels.MANAGER:
            who = everyone.get(who.manager_id) if who.manager_id else None
        if who is not None and who.is_active:
            found[who.id] = who
    return [ManagerOut(id=u.id, name=u.full_name or u.email) for u in found.values()]


async def _out(db: AsyncSession, p: Principal, teams: list[Team]) -> list[TeamOut]:
    if not teams:
        return []
    reach = await reach_of(db, p)
    everyone = {
        u.id: u
        for u in (
            await db.execute(select(User).where(User.workspace_id == p.workspace_id))
        ).scalars()
    }
    rows = (
        await db.execute(
            select(TeamMember.team_id, TeamMember.role, User.id, User.full_name, User.email)
            .join(User, User.id == TeamMember.user_id)
            .where(TeamMember.team_id.in_([t.id for t in teams]), User.is_active.is_(True))
            .order_by(TeamMember.role, User.full_name)
        )
    ).all()
    by_team: dict[uuid.UUID, list[MemberOut]] = {t.id: [] for t in teams}
    for r in rows:
        by_team[r.team_id].append(
            MemberOut(
                id=r.id,
                name=r.full_name or r.email,
                email=r.email,
                role=r.role,
                level=everyone[r.id].level,
                level_name=levels.LEVEL_NAMES[everyone[r.id].level],
                performance=reach.sees_performance_of(everyone[r.id]),
            )
        )
    writer = p.has_permission("teams", "write")
    return [
        TeamOut(
            id=t.id,
            name=t.name,
            description=t.description,
            members=by_team[t.id],
            managers=_managers([everyone[m.id] for m in by_team[t.id]], everyone),
            can_see_work=reach.everything
            or t.id in reach.teams
            or any(reach.is_responsible_for(m.id) for m in by_team[t.id]),
            can_manage=writer or any(m.id == p.user_id and m.role == "lead" for m in by_team[t.id]),
        )
        for t in teams
    ]


def _conflict(exc: IntegrityError) -> Exception:
    """A duplicate name is the user's to fix (409); anything else is a real error."""
    if "uq_teams_workspace_id_name" in str(exc.orig):
        return HTTPException(status.HTTP_409_CONFLICT, "A team with this name already exists")
    return exc


# ── routes ────────────────────────────────────────────────────────────────
@router.get("", response_model=list[TeamOut])
async def list_teams(db: Db, p: Read) -> list[TeamOut]:
    teams = list(
        (
            await db.execute(
                select(Team).where(Team.workspace_id == p.workspace_id).order_by(Team.name)
            )
        ).scalars()
    )
    return await _out(db, p, teams)


@router.get("/people", response_model=list[PersonOut])
async def people(db: Db, p: Read) -> list[PersonOut]:
    rows = (
        await db.execute(
            select(User.id, User.full_name, User.email)
            .where(User.workspace_id == p.workspace_id, User.is_active.is_(True))
            .order_by(User.full_name, User.email)
        )
    ).all()
    return [PersonOut(id=r.id, name=r.full_name or r.email, email=r.email) for r in rows]


@router.post("", response_model=TeamOut, status_code=status.HTTP_201_CREATED)
async def create_team(payload: TeamIn, db: Db, p: Write) -> TeamOut:
    await _check_people(db, p, payload.members)
    team = Team(
        workspace_id=p.workspace_id,
        created_by=p.user_id,
        name=payload.name,
        description=payload.description,
    )
    db.add(team)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise _conflict(exc) from exc
    await _set_members(db, p, team, payload.members)
    await db.commit()
    return (await _out(db, p, [team]))[0]


@router.patch("/{team_id}", response_model=TeamOut)
async def update_team(team_id: uuid.UUID, payload: TeamPatch, db: Db, p: Read) -> TeamOut:
    team = await _get(db, p, team_id)
    await _require_manage(db, p, team)
    if payload.name is not None:
        team.name = payload.name
    if "description" in payload.model_fields_set:
        team.description = payload.description
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise _conflict(exc) from exc
    return (await _out(db, p, [team]))[0]


@router.put("/{team_id}/members", response_model=TeamOut)
async def replace_members(team_id: uuid.UUID, payload: MembersIn, db: Db, p: Read) -> TeamOut:
    team = await _get(db, p, team_id)
    await _require_manage(db, p, team)
    if not p.has_permission("teams", "write") and not any(
        m.role == "lead" for m in payload.members
    ):
        # a lead may hand the team over, but not leave it with nobody able to manage it
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "Keep at least one lead on the team"
        )
    await _check_people(db, p, payload.members)
    await _set_members(db, p, team, payload.members)
    await db.commit()
    return (await _out(db, p, [team]))[0]


@router.delete("/{team_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_team(team_id: uuid.UUID, db: Db, p: Write) -> None:
    team = await _get(db, p, team_id)
    # The team's rooms and their meetings go with it (FK cascade); cancel the
    # meetings on Google first so guests aren't left with dead invites.
    events = (
        await db.execute(
            select(CalendarEvent)
            .join(SyncRoom, SyncRoom.id == CalendarEvent.room_id)
            .where(SyncRoom.team_id == team.id, CalendarEvent.google_event_id.is_not(None))
        )
    ).scalars()
    for e in events:
        try:
            await meetings.cancel(db, p.workspace_id, e)
        except meetings.ProviderError:  # best effort: an outage must not block deleting the team
            continue
    await db.delete(team)
    await db.commit()
