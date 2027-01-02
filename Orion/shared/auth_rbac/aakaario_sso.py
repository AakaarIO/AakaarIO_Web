"""Single sign-on from AakaarIO (the identity provider).

AakaarIO signs a 60-second, single-use Ed25519 JWT for a signed-in *premium*
user. Orion verifies it with the PUBLIC key only, then finds or provisions:

* that customer's own workspace (`external_ref = aakaario:user:<uid>`),
  seeded with an admin role holding the full permission catalog and a default
  sales pipeline, and
* the user (same email as their AakaarIO account, no Orion password),

and returns an ordinary Orion token pair. People invited into someone else's
workspace need no ORION plan of their own: an invitation link, or an existing
membership, signs them into the company's workspace under its plan. The same AakaarIO account always
lands in the same workspace; provisioning is idempotent and race-safe.
"""

from __future__ import annotations

import re
import secrets
import uuid
from dataclasses import dataclass

import jwt
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from shared.audit.service import AuditService
from shared.auth_rbac import invites, levels
from shared.auth_rbac.keys import token_key
from shared.auth_rbac.permissions import sync_catalog
from shared.auth_rbac.plans import PlanLimitError, apply_claims, enforce_seat, is_expired
from shared.auth_rbac.rate_limit import shared_limiter
from shared.auth_rbac.repository import PermissionRepository, RoleRepository, UserRepository
from shared.auth_rbac.service import AuthService, TokenPair
from shared.config.settings import get_settings
from shared.db.models.user import User
from shared.db.models.workspace import Workspace

ISSUER = "aakaario"
AUDIENCE = "orion"
OWNER_ROLE = "admin"
# Not a bcrypt hash: verify_password() treats it as a failed match, so an
# SSO-only account can never be entered with a password.
SSO_ONLY_PASSWORD = "!sso-only"

DEFAULT_STAGES = (
    ("Lead", 10, False, False),
    ("Qualified", 20, False, False),
    ("Proposal", 30, False, False),
    ("Negotiation", 40, False, False),
    ("Won", 90, True, False),
    ("Lost", 99, False, True),
)


class SSOError(Exception):
    """Token invalid, expired, replayed, or SSO not configured."""


class NotEntitledError(SSOError):
    """Valid token, but the AakaarIO plan does not include the CRM."""


class InvitationError(SSOError):
    """The invitation can't be accepted; the message says why and is user-safe."""


@dataclass(frozen=True, slots=True)
class SSOResult:
    user: User
    workspace: Workspace
    tokens: TokenPair
    provisioned: bool


def _verify(token: str) -> dict:
    settings = get_settings()
    key = (settings.aakaario_sso_public_key or "").replace("\\n", "\n").strip()
    if not key:
        raise SSOError("AakaarIO SSO is not configured")
    try:
        claims = jwt.decode(
            token,
            token_key(key, "EdDSA"),
            algorithms=["EdDSA"],
            audience=AUDIENCE,
            issuer=ISSUER,
            options={"require": ["exp", "iat", "sub", "jti", "email"]},
            leeway=5,
        )
    except jwt.PyJWTError as exc:
        raise SSOError("invalid sign-in link") from exc
    return claims


def _entitled(claims: dict) -> bool:
    """Does this account's own AakaarIO plan include ORION?"""
    return bool(claims.get("admin")) or claims.get("plan") in get_settings().aakaario_crm_plans


async def _seed_workspace(session: AsyncSession, workspace: Workspace) -> uuid.UUID:
    """Admin role with every permission, and a default sales pipeline."""
    from apps.crm_api.models.pipeline_stage import PipelineStage
    from apps.crm_api.repositories.pipeline_stage import PipelineStageRepository

    codes = await sync_catalog(session)
    permissions = PermissionRepository(session)
    roles = RoleRepository(session, workspace.id)
    role = await roles.get_by_name(OWNER_ROLE) or await roles.create(
        name=OWNER_ROLE, description="Every permission in the catalog"
    )
    for code in codes:
        resource, _, action = code.partition(":")
        permission = await permissions.get_by_code(resource=resource, action=action)
        if permission is not None:
            await roles.grant_permission(role_id=role.id, permission_id=permission.id)

    stages = PipelineStageRepository(session, workspace.id)
    existing = await session.execute(
        stages.scoped_select().where(PipelineStage.name.in_([s[0] for s in DEFAULT_STAGES]))
    )
    have = {stage.name for stage in existing.scalars()}
    for name, order, is_won, is_lost in DEFAULT_STAGES:
        if name not in have:
            await stages.create(name=name, order=order, is_won=is_won, is_lost=is_lost)
    return role.id


async def _top_up_owner_role(session: AsyncSession, workspace: Workspace) -> None:
    """Workspaces are seeded once; permissions added to the catalog later
    (new features) would never reach an existing owner. Grant the missing
    ones — only to the owner role, never to roles an admin narrowed."""
    from sqlalchemy import select as _select

    from shared.db.models.rbac import RolePermission

    codes = await sync_catalog(session)
    roles = RoleRepository(session, workspace.id)
    role = await roles.get_by_name(OWNER_ROLE)
    if role is None:
        return
    have = set((await session.execute(_select(RolePermission.permission_id).where(RolePermission.role_id == role.id))).scalars())
    permissions = PermissionRepository(session)
    for code in codes:
        resource, _, action = code.partition(":")
        permission = await permissions.get_by_code(resource=resource, action=action)
        if permission is not None and permission.id not in have:
            await roles.grant_permission(role_id=role.id, permission_id=permission.id)


async def _workspace_for(
    session: AsyncSession, ref: str, name: str
) -> tuple[Workspace, bool, uuid.UUID | None]:
    found = (
        (await session.execute(select(Workspace).where(Workspace.external_ref == ref)))
        .scalars()
        .first()
    )
    if found is not None:
        return found, False, None
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:40] or "workspace"
    try:
        async with session.begin_nested():
            workspace = Workspace(
                name=f"{name}'s workspace"[:200],
                slug=f"{base}-{secrets.token_hex(4)}",
                external_ref=ref,
            )
            session.add(workspace)
            await session.flush()
            role_id = await _seed_workspace(session, workspace)
        return workspace, True, role_id
    except IntegrityError:
        # A concurrent first sign-in created it; use theirs.
        found = (
            (await session.execute(select(Workspace).where(Workspace.external_ref == ref)))
            .scalars()
            .one()
        )
        return found, False, None


async def _signed_in(session: AsyncSession, user: User, workspace: Workspace) -> SSOResult:
    """A member's session in a workspace that is not their own account's."""
    if is_expired(workspace):
        raise NotEntitledError("Your company's ORION plan has ended; ask its Owner to renew it")
    await AuditService(session, workspace.id).record(
        action="user.sso_signed_in",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        after={"provider": "aakaario", "member": True},
    )
    return SSOResult(
        user=user, workspace=workspace, tokens=AuthService.issue_tokens(user), provisioned=False
    )


async def exchange(session: AsyncSession, token: str, invite: str | None = None) -> SSOResult:
    claims = _verify(token)
    # Single use: a hand-off token that leaked (screen share, history) is dead.
    ttl = max(1, int(claims["exp"]) - int(claims["iat"]) + 30)
    if not await shared_limiter().once(f"sso:{claims['jti']}", ttl_seconds=ttl):
        raise SSOError("this sign-in link was already used")

    uid = str(claims["sub"])
    ref = f"aakaario:user:{uid}"
    email = str(claims["email"]).lower()
    name = str(claims.get("name") or email.split("@")[0])[:200]

    if invite:
        try:
            joiner, company = await invites.accept(
                session,
                invite,
                email=email,
                name=name,
                external_ref=ref,
                password=SSO_ONLY_PASSWORD,
            )
        except (PlanLimitError, invites.InviteError) as exc:
            raise InvitationError(str(exc)) from exc
        return await _signed_in(session, joiner, company)
    if not _entitled(claims):
        joined = [m for m in await invites.memberships(session, ref) if m[1].external_ref != ref]
        if not joined:
            raise NotEntitledError("The CRM is part of the Premium plan")
        return await _signed_in(session, *joined[0])

    workspace, provisioned, role_id = await _workspace_for(session, ref, name)
    apply_claims(workspace, claims)
    if is_expired(workspace):
        raise NotEntitledError("Your ORION plan has ended; renew it in AakaarIO")
    users = UserRepository(session, workspace.id)
    # The AakaarIO account first: someone may have changed their email in ORION.
    user = (
        await session.execute(
            select(User).where(User.workspace_id == workspace.id, User.external_ref == ref)
        )
    ).scalars().first() or await users.get_by_email(email)
    if user is None:
        try:
            await enforce_seat(session, workspace.id)
        except PlanLimitError as exc:
            raise NotEntitledError(str(exc)) from exc
        user = await users.create(
            email=email, full_name=name, hashed_password=SSO_ONLY_PASSWORD, external_ref=ref
        )
        roles = RoleRepository(session, workspace.id)
        role = await roles.get_by_name(OWNER_ROLE)
        if role_id is None and role is None:
            role_id = await _seed_workspace(session, workspace)
        await roles.assign_to_user(user_id=user.id, role_id=role_id or role.id)  # type: ignore[union-attr]
    if not user.is_active:
        raise SSOError("this account is disabled")
    if user.level != levels.OWNER:  # the account a workspace belongs to always owns it
        user.level = levels.OWNER
        await session.flush()
    if not provisioned:
        await _top_up_owner_role(session, workspace)

    await AuditService(session, workspace.id).record(
        action="user.sso_signed_in",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        after={
            "provider": "aakaario",
            "provisioned_workspace": provisioned,
            "plan": claims.get("plan"),
        },
    )
    return SSOResult(
        user=user,
        workspace=workspace,
        tokens=AuthService.issue_tokens(user),
        provisioned=provisioned,
    )


__all__ = ["InvitationError", "NotEntitledError", "SSOError", "SSOResult", "exchange"]
