"""The HubSpot OAuth flow — the one fully concrete integration this phase
ships (see `shared.integrations.oauth`'s module docstring). The token
exchange itself needs a real registered HubSpot app and network egress,
neither available in this environment — see PHASE_SUMMARY.md.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status

from apps.databelt_api.schemas.integration import (
    AuthorizationUrlResponse,
    OAuthCallbackRequest,
    OAuthTokenResponse,
)
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.config.settings import get_settings
from shared.integrations.oauth import HubSpotOAuthClient, OAuthError

router = APIRouter(prefix="/api/v1/integrations/hubspot", tags=["integrations"])


def _client() -> HubSpotOAuthClient:
    settings = get_settings()
    if not settings.hubspot_client_id:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="HubSpot integration is not configured (ORION_HUBSPOT_CLIENT_ID unset)",
        )
    return HubSpotOAuthClient(
        client_id=settings.hubspot_client_id,
        client_secret=settings.hubspot_client_secret.get_secret_value(),
        scope="crm.objects.contacts.read crm.objects.deals.read",
    )


@router.get("/authorize", response_model=AuthorizationUrlResponse)
async def authorize(
    redirect_uri: str,
    principal: Annotated[Principal, Depends(require_permission("integrations", "write"))],
) -> AuthorizationUrlResponse:
    url = _client().authorization_url(state=str(principal.workspace_id), redirect_uri=redirect_uri)
    return AuthorizationUrlResponse(authorization_url=url)


@router.post("/callback", response_model=OAuthTokenResponse)
async def callback(
    payload: OAuthCallbackRequest,
    principal: Annotated[Principal, Depends(require_permission("integrations", "write"))],
) -> OAuthTokenResponse:
    del principal
    try:
        token = _client().exchange_code(code=payload.code, redirect_uri=payload.redirect_uri)
    except OAuthError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    return OAuthTokenResponse(
        access_token=token.access_token,
        refresh_token=token.refresh_token,
        expires_in=token.expires_in,
        token_type=token.token_type,
    )


__all__ = ["router"]
