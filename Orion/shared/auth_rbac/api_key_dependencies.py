"""API-key auth dependency — a parallel path to `dependencies.py`'s JWT
`require_permission`, for machine-to-machine callers. Uses a distinct
`X-API-Key` header rather than `Authorization: Bearer`, so there is never
ambiguity about which credential type a request presented.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable, Coroutine
from dataclasses import dataclass
from typing import Annotated, Any

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac.api_key_service import authenticate
from shared.auth_rbac.rate_limit import shared_limiter
from shared.db.models.api_key import ApiKey, ApiKeyScope, scope_satisfies
from shared.db.session import get_session

# Limits are enforced through Redis so they hold across every API replica
# (see SharedRateLimiter); a Redis outage degrades to a per-process limit.


@dataclass(frozen=True, slots=True)
class ApiKeyPrincipal:
    api_key_id: uuid.UUID
    workspace_id: uuid.UUID
    scope: ApiKeyScope


async def _resolve_api_key(
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    x_api_key: Annotated[str | None, Header()] = None,
) -> ApiKey:
    if not x_api_key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing X-API-Key header"
        )
    key = await authenticate(session, x_api_key)
    if key is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid API key")

    if not await shared_limiter().hit(f"apikey:{key.id}", limit=key.rate_limit_per_minute):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded",
            headers={"Retry-After": "2"},
        )
    return key


def require_api_key_scope(
    min_scope: ApiKeyScope,
) -> Callable[[ApiKey], Coroutine[Any, Any, ApiKeyPrincipal]]:
    async def _dependency(key: Annotated[ApiKey, Depends(_resolve_api_key)]) -> ApiKeyPrincipal:
        if not scope_satisfies(key.scope, min_scope):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    f"API key scope {key.scope.value} does not satisfy required "
                    f"{min_scope.value}"
                ),
            )
        return ApiKeyPrincipal(api_key_id=key.id, workspace_id=key.workspace_id, scope=key.scope)

    return _dependency


__all__ = ["ApiKeyPrincipal", "require_api_key_scope"]
