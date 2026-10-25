"""The external, API-key-authenticated surface — machine callers
(integration partners, scripts) present `X-API-Key` instead of a user JWT.
This router exists specifically to exercise every scope level end to end
(the acceptance criterion: "a READ-scoped key gets 403 on write; an
ADMIN-scoped key succeeds"); real business endpoints would gain the same
`require_api_key_scope(...)` dependency as they're built.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends

from shared.auth_rbac.api_key_dependencies import ApiKeyPrincipal, require_api_key_scope
from shared.db.models.api_key import ApiKeyScope

router = APIRouter(prefix="/api/v1/external", tags=["external"])


@router.get("/ping")
async def ping(
    principal: Annotated[ApiKeyPrincipal, Depends(require_api_key_scope(ApiKeyScope.READ))],
) -> dict[str, str]:
    return {"status": "ok", "workspace_id": str(principal.workspace_id)}


@router.post("/echo")
async def echo(
    payload: dict[str, object],
    principal: Annotated[ApiKeyPrincipal, Depends(require_api_key_scope(ApiKeyScope.WRITE))],
) -> dict[str, object]:
    del principal
    return {"echoed": payload}


@router.delete("/example/{item_id}")
async def delete_example(
    item_id: str,
    principal: Annotated[ApiKeyPrincipal, Depends(require_api_key_scope(ApiKeyScope.DELETE))],
) -> dict[str, str]:
    del principal
    return {"deleted": item_id}


@router.get("/admin/status")
async def admin_status(
    principal: Annotated[ApiKeyPrincipal, Depends(require_api_key_scope(ApiKeyScope.ADMIN))],
) -> dict[str, str]:
    return {"status": "admin-ok", "api_key_id": str(principal.api_key_id)}


__all__ = ["router"]
