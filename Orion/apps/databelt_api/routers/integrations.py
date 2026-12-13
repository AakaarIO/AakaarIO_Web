"""APIs & Integrations — the catalogue of what this workspace can connect,
and the HubSpot OAuth connection.

    GET    /api/v1/integrations                      providers, connectors, webhooks, API keys — real state only
    GET    /api/v1/integrations/hubspot/authorize    start OAuth (signed, single-use state)          integrations:write
    POST   /api/v1/integrations/hubspot/callback     finish OAuth: tokens → vault, verified by HubSpot integrations:write
    POST   /api/v1/integrations/hubspot/check        re-verify the stored connection now                integrations:write
    DELETE /api/v1/integrations/hubspot              disconnect (tokens deleted)                        integrations:write

SEC-004: `state` used to be the workspace id (predictable, never checked) and
the callback returned HubSpot's access + refresh tokens to the browser. Now
the state is an HMAC-signed, expiring, single-use value bound to this
workspace and user; tokens are only stored as vault ciphertext; and a
connection is "connected" only after HubSpot answers an authenticated call.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from apps.databelt_api.models.data_source import ConnectorType, DataSource
from apps.databelt_api.schemas.integration import AuthorizationUrlResponse, OAuthCallbackRequest
from shared.audit.service import AuditService
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.rate_limit import shared_limiter
from shared.auth_rbac.service import Principal
from shared.config.settings import get_settings
from shared.db.models.api_key import ApiKey
from shared.db.models.integration_connection import IntegrationConnection
from shared.db.models.webhook import WebhookSubscription
from shared.db.session import get_session
from shared.integrations.oauth import HubSpotOAuthClient, OAuthError, OAuthToken
from shared.security.vault import CredentialVault, EncryptedSecret

router = APIRouter(tags=["integrations"])
Read = Annotated[Principal, Depends(require_permission("integrations", "read"))]
Write = Annotated[Principal, Depends(require_permission("integrations", "write"))]
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
STATE_TTL = 600
HUBSPOT_ACCOUNT_URL = "https://api.hubapi.com/account-info/v3/details"


def _client() -> HubSpotOAuthClient:
    settings = get_settings()
    if not settings.hubspot_client_id:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "HubSpot isn't configured on this server (ORION_HUBSPOT_CLIENT_ID unset)")
    return HubSpotOAuthClient(client_id=settings.hubspot_client_id, client_secret=settings.hubspot_client_secret.get_secret_value(),
                              scope="crm.objects.contacts.read crm.objects.deals.read")


# ── signed OAuth state ────────────────────────────────────────────────────
def _sign(body: bytes) -> str:
    key = f"oauth-state:{get_settings().jwt_secret.get_secret_value()}".encode()
    return hmac.new(key, body, hashlib.sha256).hexdigest()


def make_state(principal: Principal, redirect_uri: str) -> str:
    body = json.dumps({"ws": str(principal.workspace_id), "u": str(principal.user_id), "n": secrets.token_urlsafe(16),
                       "exp": int(time.time()) + STATE_TTL, "r": redirect_uri}, separators=(",", ":")).encode()
    return base64.urlsafe_b64encode(body).decode().rstrip("=") + "." + _sign(body)


async def check_state(state: str, principal: Principal, redirect_uri: str) -> None:
    try:
        b64, sig = state.rsplit(".", 1)
        body = base64.urlsafe_b64decode(b64 + "=" * (-len(b64) % 4))
        claims = json.loads(body)
    except (ValueError, json.JSONDecodeError) as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid OAuth state") from exc
    if not hmac.compare_digest(sig, _sign(body)):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid OAuth state")
    if claims.get("exp", 0) < time.time():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This connection attempt expired — start again")
    if claims.get("ws") != str(principal.workspace_id) or claims.get("u") != str(principal.user_id) or claims.get("r") != redirect_uri:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This connection was started by someone else or for another workspace")
    if not await shared_limiter().once(f"oauth:{claims['n']}", ttl_seconds=STATE_TTL + 60):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This connection link was already used")


# ── HubSpot verification ──────────────────────────────────────────────────
def _account_info(access_token: str) -> dict[str, Any]:
    import httpx

    r = httpx.get(HUBSPOT_ACCOUNT_URL, headers={"Authorization": f"Bearer {access_token}"}, timeout=10.0)
    if r.status_code != 200:
        raise OAuthError(f"HubSpot answered {r.status_code}")
    return r.json()


def _seal(token: OAuthToken) -> bytes:
    payload = json.dumps({"access_token": token.access_token, "refresh_token": token.refresh_token,
                          "expires_at": int(time.time()) + int(token.expires_in or 0)})
    return CredentialVault().encrypt(payload).to_bytes()


def _open(blob: bytes) -> dict[str, Any]:
    return json.loads(CredentialVault().decrypt(EncryptedSecret.from_bytes(blob)))


def _public(c: IntegrationConnection | None) -> dict[str, Any] | None:
    if c is None:
        return None
    return {"id": str(c.id), "provider": c.provider, "status": c.status, "external_account": c.external_account, "scopes": c.scopes,
            "connected_at": c.connected_at.isoformat() if c.connected_at else None,
            "last_check_at": c.last_check_at.isoformat() if c.last_check_at else None, "last_check_ok": c.last_check_ok, "last_error": c.last_error}


async def _connection(db: AsyncSession, ws: Any, provider: str) -> IntegrationConnection | None:
    return (await db.execute(select(IntegrationConnection).where(IntegrationConnection.workspace_id == ws,
                                                                 IntegrationConnection.provider == provider))).scalar_one_or_none()


# ── catalogue ─────────────────────────────────────────────────────────────
@router.get("/api/v1/integrations")
async def catalogue(db: Db, principal: Read) -> dict[str, Any]:
    ws = principal.workspace_id
    settings = get_settings()
    hubspot = await _connection(db, ws, "hubspot")
    sources = (await db.execute(select(DataSource.connector_type, func.count(), func.max(DataSource.last_test_at),
                                       func.count().filter(DataSource.last_test_ok.is_(False)))
                                .where(DataSource.workspace_id == ws).group_by(DataSource.connector_type))).all()
    by_type = {t.value if hasattr(t, "value") else str(t): (n, last, bad) for t, n, last, bad in sources}
    hooks = (await db.execute(select(WebhookSubscription).where(WebhookSubscription.workspace_id == ws))).scalars().all()
    keys = (await db.execute(select(func.count()).select_from(ApiKey).where(ApiKey.workspace_id == ws, ApiKey.is_active.is_(True)))).scalar_one()
    return {
        "checked_at": datetime.now(UTC).isoformat(),
        "providers": [{"id": "hubspot", "name": "HubSpot", "kind": "oauth", "configured": bool(settings.hubspot_client_id),
                       "scopes": ["crm.objects.contacts.read", "crm.objects.deals.read"], "connection": _public(hubspot),
                       "docs": "https://developers.hubspot.com/docs/api/oauth-quickstart-guide"}],
        "connectors": [{"type": t.value, "sources": by_type.get(t.value, (0, None, 0))[0],
                        "last_test_at": (by_type.get(t.value, (0, None, 0))[1] or None) and by_type[t.value][1].isoformat(),
                        "failing": by_type.get(t.value, (0, None, 0))[2]} for t in ConnectorType],
        "webhooks": {"subscriptions": len(hooks), "active": sum(1 for h in hooks if h.is_active),
                     "failing_tests": sum(1 for h in hooks if ((h.metadata_ or {}).get("last_test") or {}).get("ok") is False)},
        "api_keys": {"active": int(keys)},
    }


# ── HubSpot ───────────────────────────────────────────────────────────────
@router.get("/api/v1/integrations/hubspot/authorize", response_model=AuthorizationUrlResponse)
async def authorize(redirect_uri: str, principal: Write) -> AuthorizationUrlResponse:
    client = _client()
    return AuthorizationUrlResponse(authorization_url=client.authorization_url(state=make_state(principal, redirect_uri), redirect_uri=redirect_uri))


@router.post("/api/v1/integrations/hubspot/callback")
async def callback(payload: OAuthCallbackRequest, db: Db, principal: Write) -> dict[str, Any]:
    client = _client()
    await check_state(payload.state or "", principal, payload.redirect_uri)
    try:
        token = await run_in_threadpool(client.exchange_code, code=payload.code, redirect_uri=payload.redirect_uri)
        info = await run_in_threadpool(_account_info, token.access_token)
    except OAuthError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"HubSpot refused the connection: {exc}") from exc
    now = datetime.now(UTC)
    c = await _connection(db, principal.workspace_id, "hubspot")
    if c is None:
        c = IntegrationConnection(workspace_id=principal.workspace_id, created_by=principal.user_id, provider="hubspot")
        db.add(c)
    c.encrypted_credential, c.status, c.connected_at = _seal(token), "connected", now
    c.external_account = str(info.get("portalId") or info.get("hubId") or "")[:200] or None
    c.scopes, c.last_check_at, c.last_check_ok, c.last_error = ["crm.objects.contacts.read", "crm.objects.deals.read"], now, True, None
    await db.flush()
    await AuditService(db, principal.workspace_id).record(action="integration.connected", entity_type="integration", entity_id=c.id,
                                                          actor_id=principal.user_id, after={"provider": "hubspot", "account": c.external_account})
    return {"connection": _public(c)}


@router.post("/api/v1/integrations/hubspot/check")
async def check(db: Db, principal: Write) -> dict[str, Any]:
    c = await _connection(db, principal.workspace_id, "hubspot")
    if c is None or not c.encrypted_credential:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "HubSpot isn't connected")
    creds = _open(c.encrypted_credential)
    now = datetime.now(UTC)
    try:
        if creds.get("expires_at", 0) < time.time() + 60 and creds.get("refresh_token"):
            token = await run_in_threadpool(_client().refresh, refresh_token=creds["refresh_token"])
            c.encrypted_credential = _seal(token)
            creds = _open(c.encrypted_credential)
        await run_in_threadpool(_account_info, creds["access_token"])
        c.status, c.last_check_ok, c.last_error = "connected", True, None
    except OAuthError as exc:
        c.status, c.last_check_ok, c.last_error = "error", False, str(exc)[:500]
    c.last_check_at = now
    await db.flush()
    return {"connection": _public(c)}


@router.delete("/api/v1/integrations/hubspot")
async def disconnect(db: Db, principal: Write) -> dict[str, Any]:
    c = await _connection(db, principal.workspace_id, "hubspot")
    if c is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "HubSpot isn't connected")
    await AuditService(db, principal.workspace_id).record(action="integration.disconnected", entity_type="integration", entity_id=c.id,
                                                          actor_id=principal.user_id, before={"provider": "hubspot", "account": c.external_account})
    await db.delete(c)
    await db.flush()
    return {"result": "disconnected"}


__all__ = ["check_state", "make_state", "router"]
