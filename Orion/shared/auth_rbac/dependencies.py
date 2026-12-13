"""FastAPI auth dependencies — the boundary routers are required to go through.

global_rule 1: Router -> Auth/RBAC dependency -> Service. A router that needs
authorisation declares `Depends(require_permission(...))`; it never inspects
permissions inline.
"""

from __future__ import annotations

from collections.abc import Callable, Coroutine
from typing import Annotated, Any

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac.service import AuthService, Principal
from shared.auth_rbac.tokens import TokenError, decode_access_token
from shared.db.session import get_session

# auto_error=False so a missing header produces our own 401 with a
# WWW-Authenticate challenge rather than FastAPI's bare 403.
_bearer = HTTPBearer(auto_error=False)

_UNAUTHENTICATED = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Not authenticated",
    headers={"WWW-Authenticate": "Bearer"},
)


async def get_current_principal(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> Principal:
    """Resolve the bearer token to a Principal, or raise 401.

    Tenancy comes from the token's `workspace_id` claim and is handed straight
    to the workspace-scoped repositories — a caller cannot widen their own
    scope by passing a different id in the path or body.
    """
    if credentials is None or not credentials.credentials:
        raise _UNAUTHENTICATED

    try:
        claims = decode_access_token(credentials.credentials)
    except TokenError as exc:
        raise _UNAUTHENTICATED from exc

    service = AuthService(session, claims.workspace_id)
    principal = await service.load_principal(claims.user_id, token_version=claims.token_version)
    if principal is None:
        # Valid signature, but the user is gone, deactivated, or the token
        # was revoked (token_version bumped) since issue.
        raise _UNAUTHENTICATED

    from shared.auth_rbac.plans import is_expired
    from shared.db.models.workspace import Workspace

    workspace = await session.get(Workspace, principal.workspace_id)
    if is_expired(workspace):
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail="Your ORION plan has ended; renew it in AakaarIO to keep using the CRM",
        )
    return principal


# The spec names this dependency `get_current_user`; it resolves to the
# Principal (user + tenancy + permissions) rather than the raw ORM row,
# because every downstream caller needs the permission set too.
get_current_user = get_current_principal

CurrentPrincipal = Annotated[Principal, Depends(get_current_principal)]
CurrentUser = CurrentPrincipal


def require_permission(
    resource: str,
    action: str,
) -> Callable[[Principal], Coroutine[Any, Any, Principal]]:
    """Build a dependency asserting the caller holds `resource:action`.

    Usage:
        @router.get("/runs", dependencies=[Depends(require_permission("runs", "read"))])

    or, when the handler needs the caller:
        principal: Principal = Depends(require_permission("runs", "read"))
    """

    async def _dependency(principal: CurrentPrincipal) -> Principal:
        if not principal.has_permission(resource, action):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing required permission: {resource}:{action}",
            )
        return principal

    return _dependency


__all__ = [
    "CurrentPrincipal",
    "CurrentUser",
    "get_current_principal",
    "get_current_user",
    "require_permission",
]
