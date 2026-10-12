# app/api/orion.py
# AakaarIO <-> Orion (Agent 6, Maintenance + CRM).
#
#   GET  /api/v1/app/orion/status     -> is the CRM available to this account
#   POST /api/v1/app/orion/sso        -> premium only: one-time hand-off URL into Orion
#   POST /api/v1/app/orion/webhooks   -> Orion -> Maintenance Agent signals (HMAC-signed)

import hashlib
import hmac
import json
import logging
import time

from fastapi import APIRouter, Header, HTTPException, Request
from fastapi.responses import JSONResponse
from sqlmodel import Session

from app.core.config import ORION_SSO_PRIVATE_KEY, ORION_WEB_URL, ORION_WEBHOOK_SECRET, limiter, user_or_ip
from app.core.deps import CurrentUser, PremiumUser
from app.core.sso import SSONotConfigured, handoff_token
from app.models import engine
from app.models.user import Plan

log = logging.getLogger("aakaario.api.orion")

orionAPI = APIRouter(prefix="/api/v1/app/orion", tags=["Orion CRM (Agent 6)"])

WEBHOOK_TOLERANCE_SECONDS = 300


@orionAPI.get("/status")
def orion_status(current: CurrentUser):
    entitled = bool(current.get("crm")) or bool(current.get("is_admin"))
    return {
        "available": entitled and bool(ORION_SSO_PRIVATE_KEY),
        "premium": entitled,
        "plan": current.get("plan"),
        "configured": bool(ORION_SSO_PRIVATE_KEY),
        "upgradeRequired": not entitled,
    }


@orionAPI.post("/sso")
@limiter.limit("20/minute", key_func=user_or_ip)
def orion_sso(request: Request, current: PremiumUser):
    """
    Same account, no second login: returns a URL that signs the user into
    Orion. The token travels in the URL *fragment*, which browsers never send
    to servers, so it cannot end up in proxy or access logs.
    """
    try:
        from app.services.billing import entitlements_for

        plan = current.get("plan", Plan.TRIAL.value)
        token = handoff_token(uid=current["uid"], email=current["email"],
                              name=current.get("fullname") or current["email"],
                              plan=plan, is_admin=bool(current.get("is_admin")),
                              plan_expires_at=current.get("plan_expires_at"),
                              entitlements=entitlements_for("orion_pro" if current.get("is_admin") and
                                                            plan not in ("orion_basic", "orion_pro", "orion_trial")
                                                            else plan))
    except SSONotConfigured:
        raise HTTPException(status_code=503, detail="CRM is not configured on this server")
    return {"redirect": f"{ORION_WEB_URL.rstrip('/')}/sso#token={token}"}


# ── Orion -> Maintenance Agent ─────────────────────────────────────────────
def verify_signature(secret: str, body: bytes, signature: str | None, timestamp: str | None) -> bool:
    """
    Orion signs "<unix-ts>.<raw body>" with HMAC-SHA256. The timestamp is
    signed and must be recent, so a captured request cannot be replayed later.
    """
    if not secret or not signature or not timestamp or not timestamp.isdigit():
        return False
    if abs(time.time() - int(timestamp)) > WEBHOOK_TOLERANCE_SECONDS:
        return False
    expected = hmac.new(secret.encode(), timestamp.encode() + b"." + body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature.removeprefix("sha256="))


_seen_deliveries: dict[str, float] = {}


def _first_delivery(delivery_id: str) -> bool:
    """Webhooks are at-least-once; act on each delivery once (per process + TTL)."""
    now = time.time()
    for key, ts in list(_seen_deliveries.items()):
        if now - ts > WEBHOOK_TOLERANCE_SECONDS * 2:
            _seen_deliveries.pop(key, None)
    if delivery_id in _seen_deliveries:
        return False
    _seen_deliveries[delivery_id] = now
    return True


@orionAPI.post("/webhooks")
async def orion_webhook(
    request: Request,
    x_orion_signature: str | None = Header(default=None),
    x_orion_timestamp: str | None = Header(default=None),
):
    body = await request.body()
    if not verify_signature(ORION_WEBHOOK_SECRET, body, x_orion_signature, x_orion_timestamp):
        return JSONResponse(status_code=401, content={"error": "invalid signature"})
    try:
        event = json.loads(body)
    except ValueError:
        return JSONResponse(status_code=400, content={"error": "invalid json"})

    delivery_id = str(event.get("delivery_id") or hashlib.sha256(body).hexdigest())
    if not _first_delivery(delivery_id):
        return {"status": "duplicate"}

    from app.agents.maintenance.signals import handle_orion_signal

    with Session(engine) as session:
        outcome = handle_orion_signal(session, event)
        session.commit()
    return {"status": "accepted", "outcome": outcome}
