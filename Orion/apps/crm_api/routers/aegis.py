"""ORION AEGIS — organisation structure, permission matrix, access policies, agents.

    GET    /overview                  departments, teams, levels      aegis:read
    GET    /matrix                    default permissions per level   aegis:read
    POST   /departments               create                          Admin+
    PATCH  /departments/{id}          rename / describe               Admin+
    DELETE /departments/{id}                                          Admin+
    PUT    /departments/{id}/managers who manages it (Manager+)       Admin+
    PUT    /teams/{id}/department     place a team                    Admin+, or Manager of both
    GET    /policies                  explicit denies, timed grants   aegis:read
    POST   /policies                  deny, or grant for N hours      Admin+, above the person
    POST   /policies/{id}/revoke                                      Admin+
    GET    /agents                    AI agent identities             aegis:read
    POST   /agents                    register an agent               Admin+
    POST   /agents/{id}/revoke        stop it now                     Admin+, or its owner
    GET    /explain                   why a permission is allowed     Admin+, or yourself

All paths are under /api/v1/aegis.

Every decision is made here, on the server (docs/brain/orion-aegis.md). The
rules that keep delegation bounded:

* Nobody changes their own access, and only people below you can be targeted
  (`levels.can_manage`).
* A grant can only pass on a permission the granter holds, and it must expire.
* An agent never holds more than its owner, and never the permissions that
  change access (`pdp.AGENT_FORBIDDEN`).
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.team import Team
from shared.aegis import pdp
from shared.audit.service import AuditService
from shared.auth_rbac import levels
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.permissions import CATALOG
from shared.auth_rbac.repository import RoleRepository
from shared.auth_rbac.service import AuthService, Principal
from shared.db.models.aegis import AccessPolicy, AgentIdentity, Department, DepartmentManager
from shared.db.models.user import User
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/aegis", tags=["aegis"])
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
Read = Annotated[Principal, Depends(require_permission("aegis", "read"))]
Write = Annotated[Principal, Depends(require_permission("aegis", "write"))]

MAX_GRANT = timedelta(days=7)
KNOWN = frozenset(spec.code for spec in CATALOG)
RESOURCES = frozenset(spec.resource for spec in CATALOG)


# ── schemas ──────────────────────────────────────────────────────────────


class DepartmentIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=2000)


class DepartmentPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=2000)


class ManagersIn(BaseModel):
    user_ids: list[uuid.UUID] = Field(max_length=20)


class TeamDepartmentIn(BaseModel):
    department_id: uuid.UUID | None


class PolicyIn(BaseModel):
    effect: Literal["allow", "deny"]
    permission: str = Field(min_length=1, max_length=160)
    user_id: uuid.UUID | None = None
    agent_id: uuid.UUID | None = None
    reason: str = Field(min_length=3, max_length=500)
    #: required for a grant (at most 7 days); optional for a deny
    hours: int | None = Field(default=None, ge=1, le=int(MAX_GRANT.total_seconds() // 3600))


class AgentIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=2000)
    capabilities: list[str] = Field(default_factory=list, max_length=8)
    permissions: list[str] = Field(default_factory=list, max_length=100)

    @field_validator("capabilities")
    @classmethod
    def _known_capabilities(cls, value: list[str]) -> list[str]:
        unknown = set(value) - set(pdp.AGENT_CAPABILITIES)
        if unknown:
            raise ValueError(f"Unknown capabilities: {', '.join(sorted(unknown))}")
        return sorted(set(value))


# ── helpers ──────────────────────────────────────────────────────────────


def _admin(p: Principal) -> None:
    if p.level < levels.ADMIN:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This needs Admin access or higher")


async def _department(db: AsyncSession, p: Principal, department_id: uuid.UUID) -> Department:
    dept = await db.get(Department, department_id)
    if dept is None or dept.workspace_id != p.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Department not found")
    return dept


async def _member(db: AsyncSession, p: Principal, user_id: uuid.UUID) -> User:
    user = await db.get(User, user_id)
    if user is None or user.workspace_id != p.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Person not found")
    return user


async def _manages(db: AsyncSession, p: Principal, department_id: uuid.UUID) -> bool:
    row = await db.execute(
        select(DepartmentManager.id).where(
            DepartmentManager.department_id == department_id,
            DepartmentManager.user_id == p.user_id,
            DepartmentManager.workspace_id == p.workspace_id,
        )
    )
    return row.first() is not None


def _audit(db: AsyncSession, p: Principal) -> AuditService:
    return AuditService(db, p.workspace_id)


def _policy_out(row: AccessPolicy) -> dict[str, Any]:
    now = datetime.now(UTC)
    active = row.revoked_at is None and (row.expires_at is None or row.expires_at > now)
    return {
        "id": str(row.id),
        "effect": row.effect,
        "permission": row.permission,
        "user_id": str(row.user_id) if row.user_id else None,
        "agent_id": str(row.agent_id) if row.agent_id else None,
        "reason": row.reason,
        "expires_at": row.expires_at.isoformat() if row.expires_at else None,
        "revoked_at": row.revoked_at.isoformat() if row.revoked_at else None,
        "created_by": str(row.created_by) if row.created_by else None,
        "active": active,
    }


async def _agent_out(db: AsyncSession, agent: AgentIdentity) -> dict[str, Any]:
    owner = await AuthService(db, agent.workspace_id).load_principal(agent.owner_id)
    effective = await pdp.agent_permissions(db, agent, owner.permissions if owner else None)
    return {
        "id": str(agent.id),
        "name": agent.name,
        "description": agent.description,
        "owner_id": str(agent.owner_id),
        "capabilities": agent.capabilities,
        "permissions": agent.permissions,
        "effective_permissions": sorted(effective),
        "is_active": agent.is_active and agent.revoked_at is None,
    }


# ── structure ────────────────────────────────────────────────────────────


@router.get("/overview")
async def overview(db: Db, p: Read) -> dict[str, Any]:
    ws = p.workspace_id
    depts = (
        (
            await db.execute(
                select(Department).where(Department.workspace_id == ws).order_by(Department.name)
            )
        )
        .scalars()
        .all()
    )
    managers = (
        await db.execute(
            select(DepartmentManager.department_id, User.id, User.full_name, User.email)
            .join(User, User.id == DepartmentManager.user_id)
            .where(DepartmentManager.workspace_id == ws)
        )
    ).all()
    teams = (
        (await db.execute(select(Team).where(Team.workspace_id == ws).order_by(Team.name)))
        .scalars()
        .all()
    )
    counts = dict(
        (
            await db.execute(
                select(User.level, func.count())
                .where(User.workspace_id == ws, User.is_active.is_(True))
                .group_by(User.level)
            )
        ).all()
    )
    by_dept: dict[uuid.UUID, dict[str, Any]] = {
        d.id: {
            "id": str(d.id),
            "name": d.name,
            "description": d.description,
            "managers": [],
            "teams": [],
        }
        for d in depts
    }
    for dept_id, uid, name, email in managers:
        by_dept[dept_id]["managers"].append({"id": str(uid), "name": name, "email": email})
    unassigned: list[dict[str, str]] = []
    for t in teams:
        entry = {"id": str(t.id), "name": t.name}
        (by_dept[t.department_id]["teams"] if t.department_id in by_dept else unassigned).append(
            entry
        )
    return {
        "levels": [
            {"level": n, "name": levels.LEVEL_NAMES[n], "people": counts.get(n, 0)}
            for n in sorted(levels.LEVEL_NAMES, reverse=True)
        ],
        "departments": list(by_dept.values()),
        "unassigned_teams": unassigned,
        "you": {"level": p.level, "level_name": levels.LEVEL_NAMES[p.level]},
    }


@router.get("/matrix")
async def matrix(p: Read) -> dict[str, Any]:
    rows = []
    for spec in CATALOG:
        held = {}
        for level, (_, codes) in levels.LEVEL_ROLES.items():
            held[levels.LEVEL_NAMES[level]] = codes is None or spec.code in codes
        rows.append({"permission": spec.code, "description": spec.description, "levels": held})
    return {
        "levels": [levels.LEVEL_NAMES[n] for n in sorted(levels.LEVEL_NAMES, reverse=True)],
        "rows": rows,
    }


@router.post("/departments", status_code=status.HTTP_201_CREATED)
async def create_department(payload: DepartmentIn, db: Db, p: Write) -> dict[str, Any]:
    _admin(p)
    dept = Department(
        workspace_id=p.workspace_id,
        name=payload.name.strip(),
        description=payload.description,
        created_by=p.user_id,
    )
    db.add(dept)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "A department with that name exists") from exc
    await _audit(db, p).record(
        action="aegis.department_created",
        entity_type="department",
        entity_id=dept.id,
        actor_id=p.user_id,
        after={"name": dept.name},
    )
    return {"id": str(dept.id), "name": dept.name, "description": dept.description}


@router.patch("/departments/{department_id}")
async def update_department(
    department_id: uuid.UUID, payload: DepartmentPatch, db: Db, p: Write
) -> dict[str, Any]:
    _admin(p)
    dept = await _department(db, p, department_id)
    before = {"name": dept.name, "description": dept.description}
    if payload.name is not None:
        dept.name = payload.name.strip()
    if "description" in payload.model_fields_set:
        dept.description = payload.description
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "A department with that name exists") from exc
    await _audit(db, p).record(
        action="aegis.department_changed",
        entity_type="department",
        entity_id=dept.id,
        actor_id=p.user_id,
        before=before,
        after={"name": dept.name, "description": dept.description},
    )
    return {"id": str(dept.id), "name": dept.name, "description": dept.description}


@router.delete("/departments/{department_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_department(department_id: uuid.UUID, db: Db, p: Write) -> None:
    _admin(p)
    dept = await _department(db, p, department_id)
    await _audit(db, p).record(
        action="aegis.department_deleted",
        entity_type="department",
        entity_id=dept.id,
        actor_id=p.user_id,
        before={"name": dept.name},
    )
    await db.delete(dept)
    await db.flush()


@router.put("/departments/{department_id}/managers")
async def set_managers(
    department_id: uuid.UUID, payload: ManagersIn, db: Db, p: Write
) -> dict[str, Any]:
    _admin(p)
    dept = await _department(db, p, department_id)
    wanted = list(dict.fromkeys(payload.user_ids))
    for uid in wanted:
        user = await _member(db, p, uid)
        if not user.is_active or user.level < levels.MANAGER:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                f"{user.full_name} needs Manager level or higher to manage a department",
            )
    await db.execute(delete(DepartmentManager).where(DepartmentManager.department_id == dept.id))
    for uid in wanted:
        db.add(
            DepartmentManager(
                workspace_id=p.workspace_id,
                department_id=dept.id,
                user_id=uid,
                created_by=p.user_id,
            )
        )
    await db.flush()
    await _audit(db, p).record(
        action="aegis.department_managers_set",
        entity_type="department",
        entity_id=dept.id,
        actor_id=p.user_id,
        after={"managers": [str(u) for u in wanted]},
    )
    return {"id": str(dept.id), "managers": [str(u) for u in wanted]}


@router.put("/teams/{team_id}/department")
async def place_team(
    team_id: uuid.UUID, payload: TeamDepartmentIn, db: Db, p: Read
) -> dict[str, Any]:
    team = await db.get(Team, team_id)
    if team is None or team.workspace_id != p.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Team not found")
    if payload.department_id is not None:
        await _department(db, p, payload.department_id)
    if p.level < levels.ADMIN:
        # a Manager may move a team only between departments they manage
        touched = {d for d in (team.department_id, payload.department_id) if d is not None}
        if (
            p.level < levels.MANAGER
            or not touched
            or not all([await _manages(db, p, d) for d in touched])
            or team.department_id is None
            or payload.department_id is None
        ):
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                "Only an Admin, or the Manager of both departments, can move this team",
            )
    before = str(team.department_id or "")
    team.department_id = payload.department_id
    await db.flush()
    await _audit(db, p).record(
        action="aegis.team_department_set",
        entity_type="team",
        entity_id=team.id,
        actor_id=p.user_id,
        before={"department_id": before},
        after={"department_id": str(payload.department_id or "")},
    )
    return {
        "id": str(team.id),
        "department_id": str(payload.department_id) if payload.department_id else None,
    }


# ── policies (explicit deny, Just-in-Time grants) ─────────────────────────


@router.get("/policies")
async def list_policies(
    db: Db, p: Read, include_inactive: bool = Query(default=False)
) -> list[dict[str, Any]]:
    rows = (
        (
            await db.execute(
                select(AccessPolicy)
                .where(AccessPolicy.workspace_id == p.workspace_id)
                .order_by(AccessPolicy.created_at.desc())
                .limit(500)
            )
        )
        .scalars()
        .all()
    )
    out = [_policy_out(r) for r in rows]
    return out if include_inactive else [r for r in out if r["active"]]


def _valid_permission(code: str, effect: str) -> None:
    if code in KNOWN:
        return
    resource, _, action = code.partition(":")
    if effect == "deny" and (code == "*" or (action == "*" and resource in RESOURCES)):
        return
    raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Unknown permission: {code}")


@router.post("/policies", status_code=status.HTTP_201_CREATED)
async def create_policy(payload: PolicyIn, db: Db, p: Write) -> dict[str, Any]:
    _admin(p)
    if (payload.user_id is None) == (payload.agent_id is None):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Choose one person or one agent")
    _valid_permission(payload.permission, payload.effect)

    if payload.user_id is not None:
        if payload.user_id == p.user_id:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "You can't change your own access")
        target = await _member(db, p, payload.user_id)
        if not levels.can_manage(p, target):
            raise HTTPException(
                status.HTTP_403_FORBIDDEN, "You can only set policies for people below you"
            )
    else:
        agent = await db.get(AgentIdentity, payload.agent_id)
        if agent is None or agent.workspace_id != p.workspace_id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Agent not found")

    if payload.effect == "allow":
        if payload.hours is None:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY, "A grant needs an expiry (hours)"
            )
        if payload.permission not in p.permissions:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN, "You can only grant a permission you hold yourself"
            )
        if payload.agent_id is not None and payload.permission in pdp.AGENT_FORBIDDEN:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Agents can never hold that permission")

    expires = datetime.now(UTC) + timedelta(hours=payload.hours) if payload.hours else None
    row = AccessPolicy(
        workspace_id=p.workspace_id,
        effect=payload.effect,
        permission=payload.permission,
        user_id=payload.user_id,
        agent_id=payload.agent_id,
        reason=payload.reason.strip(),
        expires_at=expires,
        created_by=p.user_id,
    )
    db.add(row)
    await db.flush()
    await _audit(db, p).record(
        action=f"aegis.policy_{'granted' if payload.effect == 'allow' else 'denied'}",
        entity_type="access_policy",
        entity_id=row.id,
        actor_id=p.user_id,
        after=_policy_out(row),
    )
    return _policy_out(row)


@router.post("/policies/{policy_id}/revoke")
async def revoke_policy(policy_id: uuid.UUID, db: Db, p: Write) -> dict[str, Any]:
    _admin(p)
    row = await db.get(AccessPolicy, policy_id)
    if row is None or row.workspace_id != p.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Policy not found")
    if row.user_id == p.user_id and row.effect == "deny":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can't lift a deny placed on yourself")
    if (
        row.user_id is not None
        and row.user_id != p.user_id
        and not levels.can_manage(p, await _member(db, p, row.user_id))
    ):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "You can only change policies for people below you"
        )
    if row.revoked_at is None:
        row.revoked_at = datetime.now(UTC)
        row.revoked_by = p.user_id
        await db.flush()
        await _audit(db, p).record(
            action="aegis.policy_revoked",
            entity_type="access_policy",
            entity_id=row.id,
            actor_id=p.user_id,
            after={"permission": row.permission, "effect": row.effect},
        )
    return _policy_out(row)


# ── AI agent and automation identities ───────────────────────────────────


@router.get("/agents")
async def list_agents(db: Db, p: Read) -> list[dict[str, Any]]:
    rows = (
        (
            await db.execute(
                select(AgentIdentity)
                .where(AgentIdentity.workspace_id == p.workspace_id)
                .order_by(AgentIdentity.name)
            )
        )
        .scalars()
        .all()
    )
    return [await _agent_out(db, a) for a in rows]


@router.post("/agents", status_code=status.HTTP_201_CREATED)
async def create_agent(payload: AgentIn, db: Db, p: Write) -> dict[str, Any]:
    _admin(p)
    wanted = sorted(set(payload.permissions))
    unknown = [c for c in wanted if c not in KNOWN]
    if unknown:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, f"Unknown permissions: {', '.join(unknown)}"
        )
    forbidden = [c for c in wanted if c in pdp.AGENT_FORBIDDEN]
    if forbidden:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, f"Agents can never hold: {', '.join(forbidden)}"
        )
    beyond = [c for c in wanted if c not in p.permissions]
    if beyond:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, f"An agent can't get more than you hold: {', '.join(beyond)}"
        )
    agent = AgentIdentity(
        workspace_id=p.workspace_id,
        name=payload.name.strip(),
        description=payload.description,
        owner_id=p.user_id,
        capabilities=payload.capabilities,
        permissions=wanted,
        created_by=p.user_id,
    )
    db.add(agent)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "An agent with that name exists") from exc
    await _audit(db, p).record(
        action="aegis.agent_created",
        entity_type="agent",
        entity_id=agent.id,
        actor_id=p.user_id,
        after={"name": agent.name, "capabilities": agent.capabilities, "permissions": wanted},
    )
    return await _agent_out(db, agent)


@router.post("/agents/{agent_id}/revoke")
async def revoke_agent(agent_id: uuid.UUID, db: Db, p: Read) -> dict[str, Any]:
    agent = await db.get(AgentIdentity, agent_id)
    if agent is None or agent.workspace_id != p.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Agent not found")
    if agent.owner_id != p.user_id and (
        p.level < levels.ADMIN or not p.has_permission("aegis", "write")
    ):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Only its owner or an Admin can revoke an agent"
        )
    if agent.revoked_at is None:
        agent.is_active = False
        agent.revoked_at = datetime.now(UTC)
        await db.flush()
        await _audit(db, p).record(
            action="aegis.agent_revoked",
            entity_type="agent",
            entity_id=agent.id,
            actor_id=p.user_id,
        )
    return await _agent_out(db, agent)


# ── explain ──────────────────────────────────────────────────────────────


@router.get("/explain")
async def explain(
    db: Db,
    p: Read,
    permission: str = Query(min_length=1, max_length=160),
    user_id: uuid.UUID | None = None,
) -> dict[str, Any]:
    uid = user_id or p.user_id
    if uid != p.user_id:
        _admin(p)
        if not levels.can_manage(p, await _member(db, p, uid)):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only check people below you")
    roles = await RoleRepository(db, p.workspace_id).permission_codes_for_user(uid)
    who = await db.get(User, uid)
    decision = await pdp.explain(db, p.workspace_id, uid, roles, permission, who.level if who else None)
    return {
        "user_id": str(uid),
        "permission": decision.permission,
        "allowed": decision.allowed,
        "reason": decision.reason,
    }
