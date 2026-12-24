"""Authentication and RBAC business logic.

global_rule 1: this is the only layer between routers and repositories.
global_rule 4: every state-changing call here writes an audit row.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from shared.audit.service import AuditService
from shared.auth_rbac.password import hash_password, verify_password
from shared.auth_rbac.repository import RoleRepository, UserRepository
from shared.auth_rbac.tokens import create_access_token, create_refresh_token
from shared.db.models.user import User


class AuthenticationError(Exception):
    """Credentials did not identify an active user."""


class DuplicateUserError(Exception):
    """That email is already registered in this workspace."""


class AmbiguousWorkspaceError(Exception):
    """These credentials open more than one workspace; the caller must pick one."""


# Most workspaces one email can sign in to without a Workspace ID.
_MAX_WORKSPACES_PER_EMAIL = 10


async def find_workspace(session: AsyncSession, *, email: str, password: str) -> uuid.UUID:
    """The one workspace these credentials open, for a sign-in with no Workspace ID.

    Raises `AuthenticationError` (the same as a wrong password, so nothing is
    revealed about which addresses exist) when none matches, and
    `AmbiguousWorkspaceError` only when the password is right in several.
    """
    rows = await session.execute(
        select(User.workspace_id, User.hashed_password)
        .where(User.email == email.lower(), User.is_active.is_(True))
        .limit(_MAX_WORKSPACES_PER_EMAIL)
    )
    matches = [ws for ws, hashed in rows.all() if verify_password(password, hashed)]
    if not matches:
        verify_password(password, _DUMMY_HASH)  # keep the unknown-email path as slow
        raise AuthenticationError("invalid credentials")
    if len(matches) > 1:
        raise AmbiguousWorkspaceError("credentials match several workspaces")
    return matches[0]


@dataclass(frozen=True, slots=True)
class TokenPair:
    access_token: str
    refresh_token: str


@dataclass(frozen=True, slots=True)
class Principal:
    """The authenticated caller, as the rest of the stack sees them."""

    user_id: uuid.UUID
    workspace_id: uuid.UUID
    email: str
    permissions: frozenset[str]
    #: 5 Owner … 1 Employee (shared/auth_rbac/levels.py)
    level: int = 1

    def has_permission(self, resource: str, action: str) -> bool:
        return f"{resource}:{action}" in self.permissions


class AuthService:
    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._session = session
        self._workspace_id = workspace_id
        self._users = UserRepository(session, workspace_id)
        self._roles = RoleRepository(session, workspace_id)
        self._audit = AuditService(session, workspace_id)

    # ── reads ─────────────────────────────────────────────────────────────

    async def load_principal(
        self, user_id: uuid.UUID, *, token_version: int | None = None
    ) -> Principal | None:
        """The live principal, or None if the user is gone, deactivated, or —
        when `token_version` is given — the token predates a revocation."""
        user = await self._users.get(user_id)
        if user is None or not user.is_active:
            return None
        if token_version is not None and token_version != (user.token_version or 0):
            return None
        from shared.aegis.pdp import effective_permissions

        permissions = await effective_permissions(
            self._session,
            self._workspace_id,
            user.id,
            await self._roles.permission_codes_for_user(user.id),
            user.level,
        )
        return Principal(
            user_id=user.id,
            workspace_id=user.workspace_id,
            email=user.email,
            permissions=permissions,
            level=user.level,
        )

    # ── state-changing ────────────────────────────────────────────────────

    async def register_user(
        self,
        *,
        email: str,
        full_name: str,
        password: str,
        actor_id: uuid.UUID | None = None,
    ) -> User:
        if await self._users.get_by_email(email) is not None:
            raise DuplicateUserError(email.lower())
        from shared.auth_rbac.plans import enforce_seat

        await enforce_seat(self._session, self._workspace_id)

        user = await self._users.create(
            email=email.lower(),
            full_name=full_name,
            hashed_password=hash_password(password),
            created_by=actor_id,
        )
        # `after` deliberately omits hashed_password — global_rule 6.
        await self._audit.record(
            action="user.registered",
            entity_type="user",
            entity_id=user.id,
            actor_id=actor_id,
            after={"email": user.email, "full_name": user.full_name},
        )
        return user

    async def authenticate(self, *, email: str, password: str) -> tuple[User, TokenPair]:
        """Verify credentials and mint an access token.

        Raises `AuthenticationError` identically for unknown user, wrong
        password and deactivated account, so the response cannot be used to
        enumerate which addresses exist.
        """
        user = await self._users.get_by_email(email)
        if user is None or not user.is_active:
            # Still hash something so timing does not distinguish the cases.
            verify_password(password, _DUMMY_HASH)
            raise AuthenticationError("invalid credentials")
        if not verify_password(password, user.hashed_password):
            raise AuthenticationError("invalid credentials")

        tokens = self.issue_tokens(user)
        # Exactly one audit row per login attempt that succeeds.
        await self._audit.record(
            action="user.authenticated",
            entity_type="user",
            entity_id=user.id,
            actor_id=user.id,
            after={"email": user.email},
        )
        return user, tokens

    @staticmethod
    def issue_tokens(user: User) -> TokenPair:
        tv = user.token_version or 0
        return TokenPair(
            access_token=create_access_token(
                user_id=user.id, workspace_id=user.workspace_id, token_version=tv
            ),
            refresh_token=create_refresh_token(
                user_id=user.id, workspace_id=user.workspace_id, token_version=tv
            ),
        )

    async def revoke_all_tokens(self, user_id: uuid.UUID, *, reason: str) -> None:
        """Invalidate every access and refresh token issued so far."""
        user = await self._users.get(user_id)
        if user is None:
            return
        await self._users.update(user_id, token_version=(user.token_version or 0) + 1)
        await self._audit.record(
            action="user.tokens_revoked",
            entity_type="user",
            entity_id=user_id,
            actor_id=user_id,
            after={"reason": reason},
        )

    async def get_user(self, user_id: uuid.UUID) -> User | None:
        return await self._users.get(user_id)

    async def assign_role(
        self,
        *,
        user_id: uuid.UUID,
        role_id: uuid.UUID,
        actor_id: uuid.UUID | None = None,
    ) -> None:
        await self._roles.assign_to_user(user_id=user_id, role_id=role_id)
        await self._audit.record(
            action="user.role_assigned",
            entity_type="user",
            entity_id=user_id,
            actor_id=actor_id,
            after={"role_id": str(role_id)},
        )


# A syntactically valid bcrypt hash of a value nobody holds, used purely to
# equalise timing on the unknown-user path above.
_DUMMY_HASH = "$2b$12$WJ3cM4JfqfB4A0G8Yy1kMOaVJm0xk3n1eVQ2wQ2nT5cK1kq3H8oC."


__all__ = [
    "AmbiguousWorkspaceError",
    "AuthService",
    "AuthenticationError",
    "DuplicateUserError",
    "Principal",
    "TokenPair",
    "find_workspace",
]
