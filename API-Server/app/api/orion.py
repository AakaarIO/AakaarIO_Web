# app/api/orion.py
# ORION (the CRM) bridge for AakaarIO:
#
#   GET  /api/v1/app/orion/status   is the CRM available to this account (plan-based)
#   POST /api/v1/app/orion/sso      one-click hand-off: a signed token that signs the
#                                   user into ORION, same account, no second login
#
# Access comes from the AakaarIO price book (billing feature "crm"), so there is one
# source of truth for what each plan includes.

import logging

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

from app.billing import service as billing
from app.core.config import ORION_SSO_PRIVATE_KEY, ORION_WEB_URL, limiter
from app.core.deps import CurrentUser
from app.core.sso import SSONotConfigured, handoff_token

log = logging.getLogger("aakaario.api.orion")

orionAPI = APIRouter(prefix="/api/v1/app/orion", tags=["ORION CRM"])


# ORION only understands its own plan names (orion_basic / orion_pro) and an
# entitlements block that names the plan. AakaarIO plans that include the CRM
# are translated here: Enterprise and Ecosystem get ORION Pro, anything else
# entitled gets ORION Basic.
ORION_PLAN_FOR = {"enterprise": "orion_pro", "ecosystem": "orion_pro"}
ORION_ENTITLEMENTS = {
    "orion_basic": {
        "crm": True, "pipelines": "single", "reports": "basic", "nova_queries": 500, "workforce_seats": 10,
        "intelligence": "basic", "automation": False, "automation_runs": 0, "connectors": ["git"],
        "google_workspace": False, "microsoft_365": False, "api": "limited", "data_export": True,
        "dpdp_tools": True, "support": "Email, 24h response", "max_users": 25, "users_included": 10,
    },
    "orion_pro": {
        "crm": True, "pipelines": "multiple", "reports": "advanced", "nova_queries": 2000, "workforce_seats": 20,
        "intelligence": "pro", "automation": True, "automation_runs": 10000,
        "connectors": ["git", "google_workspace", "microsoft_365"], "google_workspace": True,
        "microsoft_365": True, "api": "full", "data_export": True, "dpdp_tools": True,
        "support": "Priority chat, 4 business hours", "max_users": 60, "users_included": 20,
    },
}


def _orion_plan(user_id: str) -> str:
    return ORION_PLAN_FOR.get(billing.account(user_id).plan_id, "orion_basic")


def _crm_entitled(user_id: str) -> bool:
    try:
        return billing.can(user_id, "crm")
    except billing.BillingError:
        return False


@orionAPI.get("/status")
def orion_status(current: CurrentUser):
    uid = current["uid"]
    entitled = _crm_entitled(uid)
    return {
        "available": entitled and bool(ORION_SSO_PRIVATE_KEY),
        "premium": entitled,
        "plan": billing.account(uid).plan_id,
        "orionPlan": _orion_plan(uid) if entitled else None,
        "configured": bool(ORION_SSO_PRIVATE_KEY),
        "upgradeRequired": not entitled,
    }


@orionAPI.post("/sso")
@limiter.limit("20/minute")
def orion_sso(request: Request, current: CurrentUser):
    """
    Returns a URL that signs the user into ORION. The token travels in the URL
    *fragment*, which browsers never send to servers, so it cannot end up in
    proxy or access logs.
    """
    uid = current["uid"]
    if not _crm_entitled(uid):
        return JSONResponse(status_code=402, content={"detail": "The ORION CRM is not on your plan. Choose a plan in Pricing."})
    try:
        orion_plan = _orion_plan(uid)
        token = handoff_token(
            uid=uid, email=current["email"], name=current.get("fullname") or current["email"],
            plan=orion_plan, is_admin=False, entitlements={**ORION_ENTITLEMENTS[orion_plan], "plan": orion_plan},
        )
    except SSONotConfigured:
        raise HTTPException(status_code=503, detail="CRM is not configured on this server")
    return {"redirect": f"{ORION_WEB_URL.rstrip('/')}/sso#token={token}"}
