"""Bootstrap a workspace with an admin user who holds every permission.

    python -m shared.bootstrap --workspace "Acme" --email ada@acme.test --password ...

Idempotent: re-running with the same slug and email updates nothing and just
prints the ids again, so it is safe in a Makefile target or a deploy hook.
The workspace id it prints is what the web app's login needs
(`X-Workspace-Id`); there is deliberately no API to create a workspace, since
tenant creation is an operator action, not a tenant one.
"""

from __future__ import annotations

import argparse
import asyncio
import re
import sys
import uuid
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac.levels import OWNER
from shared.auth_rbac.permissions import sync_catalog
from shared.auth_rbac.repository import PermissionRepository, RoleRepository, UserRepository
from shared.auth_rbac.service import AuthService
from shared.db.models.rbac import Role, RolePermission, UserRole
from shared.db.models.workspace import Workspace
from shared.db.session import get_sessionmaker

ADMIN_ROLE = "admin"


@dataclass(frozen=True, slots=True)
class BootstrapResult:
    workspace_id: uuid.UUID
    workspace_slug: str
    user_id: uuid.UUID
    email: str
    created_workspace: bool
    created_user: bool
    permissions: int


def slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug or "workspace"


async def bootstrap(
    session: AsyncSession,
    *,
    workspace_name: str,
    email: str,
    full_name: str,
    password: str,
    slug: str | None = None,
) -> BootstrapResult:
    slug = slug or slugify(workspace_name)

    # ── workspace ─────────────────────────────────────────────────────────
    existing = await session.execute(select(Workspace).where(Workspace.slug == slug))
    workspace = existing.scalars().first()
    created_workspace = workspace is None
    if workspace is None:
        workspace = Workspace(name=workspace_name, slug=slug)
        session.add(workspace)
        await session.flush()

    # ── a sales pipeline, so deals have stages from day one ───────────────
    from apps.crm_api.services.pipeline_stage import PipelineStageService

    await PipelineStageService(session, workspace.id).ensure_default_pipeline()

    # ── admin role with the full catalog ──────────────────────────────────
    codes = await sync_catalog(session)
    permissions = PermissionRepository(session)
    roles = RoleRepository(session, workspace.id)
    role = await roles.get_by_name(ADMIN_ROLE)
    if role is None:
        role = await roles.create(name=ADMIN_ROLE, description="Every permission in the catalog")

    held = await session.execute(
        select(RolePermission.permission_id).where(RolePermission.role_id == role.id)
    )
    held_ids = set(held.scalars().all())
    for code in codes:
        resource, _, action = code.partition(":")
        permission = await permissions.get_by_code(resource=resource, action=action)
        assert permission is not None  # sync_catalog just ensured it
        if permission.id not in held_ids:
            await roles.grant_permission(role_id=role.id, permission_id=permission.id)

    # ── admin user ────────────────────────────────────────────────────────
    users = UserRepository(session, workspace.id)
    user = await users.get_by_email(email)
    created_user = user is None
    if user is None:
        user = await AuthService(session, workspace.id).register_user(
            email=email, full_name=full_name, password=password
        )
        await roles.assign_to_user(user_id=user.id, role_id=role.id)
    elif ADMIN_ROLE not in await _role_names_for(session, roles, user.id):
        await roles.assign_to_user(user_id=user.id, role_id=role.id)

    if created_user or user.level < OWNER:
        user.level = OWNER  # the operator's admin runs the workspace
        await session.flush()

    return BootstrapResult(
        workspace_id=workspace.id,
        workspace_slug=workspace.slug,
        user_id=user.id,
        email=user.email,
        created_workspace=created_workspace,
        created_user=created_user,
        permissions=len(codes),
    )


async def _role_names_for(
    session: AsyncSession, roles: RoleRepository, user_id: uuid.UUID
) -> frozenset[str]:
    result = await session.execute(
        select(Role.name)
        .join(UserRole, UserRole.role_id == Role.id)
        .where(UserRole.user_id == user_id, Role.workspace_id == roles.workspace_id)
    )
    return frozenset(result.scalars().all())


async def _main(args: argparse.Namespace) -> int:
    async with get_sessionmaker()() as session:
        result = await bootstrap(
            session,
            workspace_name=args.workspace,
            email=args.email,
            full_name=args.full_name,
            password=args.password,
            slug=args.slug,
        )
        await session.commit()

    print(
        f"workspace  {result.workspace_id}  ({result.workspace_slug})"
        f"{'  [created]' if result.created_workspace else ''}"
    )
    print(
        f"user       {result.user_id}  ({result.email})"
        f"{'  [created]' if result.created_user else ''}"
    )
    print(f"role       {ADMIN_ROLE}  ({result.permissions} permissions)")
    print()
    print("Add to apps/web/.env.local:")
    print(f"NEXT_PUBLIC_WORKSPACE_ID={result.workspace_id}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Create a workspace and its admin user.")
    parser.add_argument("--workspace", required=True, help="Workspace display name")
    parser.add_argument("--slug", default=None, help="Workspace slug (default: from name)")
    parser.add_argument("--email", required=True)
    parser.add_argument("--full-name", default="Admin")
    parser.add_argument("--password", required=True, help="At least 8 characters")
    args = parser.parse_args(argv)
    if len(args.password) < 8:
        parser.error("--password must be at least 8 characters")
    return asyncio.run(_main(args))


if __name__ == "__main__":
    sys.exit(main())
