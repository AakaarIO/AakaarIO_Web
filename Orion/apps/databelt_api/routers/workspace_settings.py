"""Settings — the workspace, its plan, members and roles, security, audit.

    GET  /api/v1/workspace                               workspace, plan, entitlements          workspace:read
    PATCH /api/v1/workspace                              rename                                 workspace:admin, Owner
    GET  /api/v1/workspace/members                       members with their roles               workspace:read
    GET  /api/v1/workspace/roles                         roles with their permissions           workspace:read
    PUT  /api/v1/workspace/members/{user_id}/roles       set a member's roles                   workspace:admin
    POST /api/v1/workspace/me/sign-out-everywhere        revoke all of my sessions              (any signed-in user)
    GET  /api/v1/workspace/audit                         audit trail (paginated, filterable)    audit:read

Everything is workspace-scoped and server-authorised; the response is the
state actually stored after the change. The plan and entitlements come from
AakaarIO and are read-only here. Administrator access follows a person's level
(shared/auth_rbac/levels.py) and is changed in the access panel; here you can
only add or remove other roles, for people below your own level.
"""

from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from shared.audit.service import AuditService
from shared.auth_rbac import levels
from shared.auth_rbac.dependencies import get_current_principal, require_permission
from shared.auth_rbac.plans import allows
from shared.auth_rbac.service import Principal
from shared.db.models.audit import AuditLog
from shared.db.models.rbac import Permission, Role, RolePermission, UserRole
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/workspace", tags=["settings"])
Read = Annotated[Principal, Depends(require_permission("workspace", "read"))]
Admin = Annotated[Principal, Depends(require_permission("workspace", "admin"))]
AuditRead = Annotated[Principal, Depends(require_permission("audit", "read"))]
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
ADMIN_PERMISSION = ("workspace", "admin")


class WorkspacePatch(BaseModel):
    name: str = Field(min_length=1, max_length=200)


class RolesIn(BaseModel):
    role_ids: list[uuid.UUID] = Field(max_length=20)


def _ws_out(w: Workspace, members: int) -> dict[str, Any]:
    return {"id": str(w.id), "name": w.name, "slug": w.slug, "plan": w.plan, "plan_expires_at": w.plan_expires_at.isoformat() if w.plan_expires_at else None,
            "entitlements": w.entitlements or {}, "linked_to_aakaario": bool(w.external_ref), "members": members,
            # the same answers the Company page and the automation engine use (QA ORN-40)
            "automation_included": allows(w, "automation"),
            "automation_runs": (w.entitlements or {}).get("automation_runs") if w.plan else None,
            "created_at": w.created_at.isoformat() if w.created_at else None}


async def _members_count(db: AsyncSession, ws: uuid.UUID) -> int:
    # active people only, like the Company page and the seat limit
    query = select(func.count()).select_from(User).where(User.workspace_id == ws, User.is_active.is_(True))
    return int((await db.execute(query)).scalar_one())


@router.get("")
async def get_workspace(db: Db, principal: Read) -> dict[str, Any]:
    w = await db.get(Workspace, principal.workspace_id)
    if w is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Workspace not found")
    return _ws_out(w, await _members_count(db, w.id))


@router.patch("")
async def rename_workspace(payload: WorkspacePatch, db: Db, principal: Admin) -> dict[str, Any]:
    if principal.level < levels.OWNER:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only an Owner can rename the workspace")
    w = await db.get(Workspace, principal.workspace_id, with_for_update=True)
    if w is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Workspace not found")
    before, w.name = w.name, payload.name.strip()
    await db.flush()
    await AuditService(db, w.id).record(action="workspace.renamed", entity_type="workspace", entity_id=w.id, actor_id=principal.user_id,
                                        before={"name": before}, after={"name": w.name})
    return _ws_out(w, await _members_count(db, w.id))


async def _roles(db: AsyncSession, ws: uuid.UUID) -> dict[uuid.UUID, dict[str, Any]]:
    roles = (await db.execute(select(Role).where(Role.workspace_id == ws).order_by(Role.name))).scalars().all()
    perms = (await db.execute(select(RolePermission.role_id, Permission.resource, Permission.action)
                              .join(Permission, Permission.id == RolePermission.permission_id)
                              .where(RolePermission.role_id.in_([r.id for r in roles] or [uuid.uuid4()])))).all()
    out = {r.id: {"id": str(r.id), "name": r.name, "description": r.description, "permissions": []} for r in roles}
    for role_id, resource, action in perms:
        out[role_id]["permissions"].append(f"{resource}:{action}")
    for r in out.values():
        r["permissions"].sort()
        r["is_admin"] = ":".join(ADMIN_PERMISSION) in r["permissions"]
    return out


@router.get("/roles")
async def list_roles(db: Db, principal: Read) -> list[dict[str, Any]]:
    return list((await _roles(db, principal.workspace_id)).values())


@router.get("/members")
async def list_members(db: Db, principal: Read) -> list[dict[str, Any]]:
    ws = principal.workspace_id
    users = (await db.execute(select(User).where(User.workspace_id == ws).order_by(User.email))).scalars().all()
    roles = await _roles(db, ws)
    links = (await db.execute(select(UserRole.user_id, UserRole.role_id).where(UserRole.role_id.in_(list(roles) or [uuid.uuid4()])))).all()
    held: dict[uuid.UUID, list[dict[str, Any]]] = {}
    for user_id, role_id in links:
        held.setdefault(user_id, []).append({"id": str(role_id), "name": roles[role_id]["name"]})
    return [{"id": str(u.id), "email": u.email, "full_name": u.full_name, "is_active": u.is_active, "sso": bool(u.external_ref),
             "is_you": u.id == principal.user_id, "roles": held.get(u.id, []), "created_at": u.created_at.isoformat() if u.created_at else None}
            for u in users]


@router.put("/members/{user_id}/roles")
async def set_roles(user_id: uuid.UUID, payload: RolesIn, db: Db, principal: Admin) -> dict[str, Any]:
    ws = principal.workspace_id
    user = (await db.execute(select(User).where(User.id == user_id, User.workspace_id == ws).with_for_update())).scalar_one_or_none()
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Member not found")
    roles = await _roles(db, ws)
    wanted = set(payload.role_ids)
    unknown = wanted - set(roles)
    if unknown:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Role not found")  # includes another workspace's roles
    if user.id != principal.user_id and not levels.can_manage(principal, user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only change people below your own level")
    if any(roles[r]["is_admin"] for r in wanted) != (user.level >= levels.ADMIN):
        raise HTTPException(status.HTTP_409_CONFLICT, "Administrator access follows a person's level. Change it in the Admin panel, under People & Access")
    current = set((await db.execute(select(UserRole.role_id).where(UserRole.user_id == user.id, UserRole.role_id.in_(list(roles))))).scalars())
    await db.execute(delete(UserRole).where(UserRole.user_id == user.id, UserRole.role_id.in_(list(current - wanted) or [uuid.uuid4()])))
    for rid in wanted - current:
        db.add(UserRole(user_id=user.id, role_id=rid))
    await db.flush()
    await AuditService(db, ws).record(action="member.roles_changed", entity_type="user", entity_id=user.id, actor_id=principal.user_id,
                                      before={"roles": sorted(roles[r]["name"] for r in current)}, after={"roles": sorted(roles[r]["name"] for r in wanted)})
    return {"id": str(user.id), "roles": [{"id": str(r), "name": roles[r]["name"]} for r in sorted(wanted, key=lambda r: roles[r]["name"])]}


@router.post("/me/sign-out-everywhere")
async def sign_out_everywhere(db: Db, principal: Annotated[Principal, Depends(get_current_principal)]) -> dict[str, Any]:
    user = (await db.execute(select(User).where(User.id == principal.user_id, User.workspace_id == principal.workspace_id).with_for_update())).scalar_one()
    user.token_version += 1
    await db.flush()
    await AuditService(db, principal.workspace_id).record(action="user.signed_out_everywhere", entity_type="user", entity_id=user.id,
                                                          actor_id=user.id, after={"token_version": user.token_version})
    return {"result": "signed_out", "detail": "Every session for this account has been revoked, this one included."}


@router.get("/audit")
async def audit_trail(db: Db, principal: AuditRead, limit: Annotated[int, Query(ge=1, le=200)] = 50, offset: Annotated[int, Query(ge=0)] = 0,
                      action: Annotated[str | None, Query(max_length=100)] = None, entity_type: Annotated[str | None, Query(max_length=100)] = None) -> dict[str, Any]:
    base = select(AuditLog).where(AuditLog.workspace_id == principal.workspace_id)
    if action:
        base = base.where(AuditLog.action.startswith(action))
    if entity_type:
        base = base.where(AuditLog.entity_type == entity_type)
    total = (await db.execute(select(func.count()).select_from(base.subquery()))).scalar_one()
    rows = (await db.execute(base.order_by(AuditLog.created_at.desc()).limit(limit).offset(offset))).scalars().all()
    users = {u.id: u.email for u in (await db.execute(select(User).where(User.id.in_({r.actor_id for r in rows if r.actor_id} or {uuid.uuid4()})))).scalars()}
    return {"total": total, "items": [{"id": str(r.id), "action": r.action, "entity_type": r.entity_type, "entity_id": str(r.entity_id) if r.entity_id else None,
                                       "actor": users.get(r.actor_id) if r.actor_id else "system", "before": r.before, "after": r.after,
                                       "at": r.created_at.isoformat() if r.created_at else None} for r in rows]}


__all__ = ["router"]
