"""API key management — JWT-authenticated (an operator managing keys for
their workspace), distinct from the keys themselves, which authenticate
machine callers via `apps.databelt_api.routers.external`.
"""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.schemas.api_key import ApiKeyCreate, ApiKeyCreated, ApiKeyRead
from shared.auth_rbac.api_key_service import ApiKeyService
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.models.api_key import ApiKeyScope
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/api-keys", tags=["api-keys"])


@router.post("", response_model=ApiKeyCreated, status_code=status.HTTP_201_CREATED)
async def create_api_key(
    payload: ApiKeyCreate,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("api_keys", "write"))],
) -> ApiKeyCreated:
    # A key must never carry more power than the person minting it: only a
    # workspace admin may create an ADMIN-scope key.
    if payload.scope == ApiKeyScope.ADMIN and not principal.has_permission("workspace", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only workspace admins can create ADMIN-scope API keys",
        )
    created = await ApiKeyService(session, principal.workspace_id).create(
        name=payload.name,
        scope=payload.scope,
        rate_limit_per_minute=payload.rate_limit_per_minute,
        actor_id=principal.user_id,
    )
    return ApiKeyCreated(
        key=ApiKeyRead.model_validate(created.row), plaintext_key=created.plaintext_key
    )


@router.get("", response_model=list[ApiKeyRead])
async def list_api_keys(
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("api_keys", "read"))],
) -> list[ApiKeyRead]:
    rows = await ApiKeyService(session, principal.workspace_id).list()
    return [ApiKeyRead.model_validate(row) for row in rows]


@router.delete("/{key_id}", status_code=status.HTTP_204_NO_CONTENT, response_model=None)
async def revoke_api_key(
    key_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("api_keys", "write"))],
) -> None:
    revoked = await ApiKeyService(session, principal.workspace_id).revoke(
        key_id, actor_id=principal.user_id
    )
    if not revoked:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="API key not found")


__all__ = ["router"]
