# app/api/orion.py
# ORION (the CRM) bridge for AakaarIO — what the planet orb in the header opens.
#
#   GET  /api/v1/app/orion/status   who's signing in, is the CRM on their plan, is the bridge
#                                   configured, and the AakaarIO data ORION starts from
#   POST /api/v1/app/orion/sso      one-click hand-off: a signed, 60-second, single-use token
#                                   that signs the user into ORION (same account, no second login)
#        ?member=true               for people invited into a company's ORION: no plan of their own
#                                   needed. The token then grants nothing by itself; ORION lets them
#                                   in only with an invitation or an existing membership.
#
#   GET/POST /api/v1/app/orion/verify  a 2FA code, checked again before ORION's vault opens
#
#   POST /api/v1/app/orion/mail   ORION's servers hand their emails (sign-in codes, invitations,
#                                 alerts, automation emails) to AakaarIO, which sends them with
#                                 its own mail account. Server-to-server only: needs the shared
#                                 ORION_MAIL_SECRET as a bearer token.
#
# Access comes from the price book (feature "crm"): included on Max (ORION Basic),
# Enterprise and Ecosystem (ORION Pro), the contract add-on "orion_crm", or an ORION
# plan bought on its own — checkout.orion_access() decides (app/billing/checkout.py).
# The CRM itself is a separate app (ORION_WEB_URL); app/core/sso.py signs the token.

import hmac
from typing import Literal
import logging
import time

import httpx

from fastapi import APIRouter, FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlmodel import Session, func, select

from app.billing import checkout, pricebook as pb, service as billing
from app.core import email as mailer
from app.core.config import ORION_INTERNAL_WEB_URL, ORION_MAIL_SECRET, ORION_WEB_URL, limiter
from app.core.deps import CurrentUser
from app.core import sso
from app.core.auth import verify2FAcode
from app.maintenance.models import MaintProject
from app.models import SessionDep
from app.models.user import User
from app.sitehost.models import DeployTarget

log = logging.getLogger("aakaario.api.orion")

orionAPI = APIRouter(prefix="/api/v1/app/orion", tags=["ORION CRM"])

# What each ORION plan allows. A plan bought on its own has a lower max_users
# (the people it includes plus any seat packs): checkout.orion_access() works that out.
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


# Not an ORION plan: tells ORION this account only comes as someone's team member.
MEMBER_PLAN = "member"


_reach: dict = {"url": None, "ok": False, "at": 0.0}


def _crm_reachable() -> bool:
    """Is the CRM web app answering at its internal or public URL? Checked before sending
    anyone there, so a stopped CRM reads as "offline", not a dead page.
    Cached for 15 seconds; a 1.5-second timeout keeps /status quick."""
    url = ORION_INTERNAL_WEB_URL or ORION_WEB_URL
    now = time.monotonic()
    if _reach["url"] == url and now - _reach["at"] < 15:
        return _reach["ok"]
    try:
        ok = httpx.get(f"{url}/sso", timeout=1.5, follow_redirects=True).status_code < 400
    except httpx.HTTPError:
        ok = False
    _reach.update(url=url, ok=ok, at=now)
    return ok


def _error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"code": code, "message": message})


def _access(uid: str) -> tuple[dict, str]:
    """(what the account may use in ORION, AakaarIO plan id). A read-only or suspended account can't open it."""
    acc = billing.account(uid)
    access = checkout.orion_access(uid, acc.plan_id)
    return ({**access, "level": None} if acc.status in ("read_only", "suspended") else access), acc.plan_id


def _profile(session: Session, current: dict) -> dict:
    """Who is signing in (shown on ORION's sign-in step)."""
    user = session.exec(select(User).where(User.email == current["email"])).first()
    return {"email": current["email"], "name": (user.fullname if user else "") or current["email"].split("@")[0]}


def _workspace(session: Session, uid: str) -> dict:
    """The AakaarIO data ORION's workspace starts from: live apps (Deployer.io
    production targets) and projects watched by Maintenance."""
    def count(stmt) -> int:
        return int(session.exec(stmt).one() or 0)

    return {
        "live_apps": count(select(func.count()).select_from(DeployTarget).where(
            DeployTarget.owner_uid == uid, DeployTarget.env == "production", DeployTarget.active_deployment_id.is_not(None))),
        "monitored_projects": count(select(func.count()).select_from(MaintProject).where(MaintProject.owner_uid == uid)),
    }


@orionAPI.get("/status")
def orion_status(current: CurrentUser, session: SessionDep):
    uid = current["uid"]
    access, plan = _access(uid)
    entitled = access["level"] is not None
    configured = bool(sso.ORION_SSO_PRIVATE_KEY)
    online = configured and entitled and _crm_reachable()
    return {
        "available": entitled and configured and online,
        "entitled": entitled,
        "plan": plan,
        "planName": pb.PLANS.get(plan, {}).get("name", plan.title()),
        "orionPlan": access["level"],
        # an ORION plan bought on its own: when it ends, or that it has ended
        "orionUntil": access["until"].isoformat() if entitled and access["until"] else None,
        "orionEnded": None if entitled else checkout.orion_ended(uid),
        "configured": configured,
        "online": online,
        "crmUrl": ORION_WEB_URL,
        "upgradeRequired": not entitled,
        "account": _profile(session, current),
        "workspace": _workspace(session, uid),
    }


@orionAPI.post("/sso")
@limiter.limit("20/minute")
def orion_sso(request: Request, current: CurrentUser, session: SessionDep, member: bool = False):
    """
    Returns a URL that signs the user into ORION. The token travels in the URL
    *fragment*, which browsers never send to servers, so it can't end up in
    proxy or access logs.
    """
    uid = current["uid"]
    access, plan = _access(uid)
    entitled = access["level"] is not None
    joining = member and not entitled and billing.account(uid).status != "suspended"
    if not entitled and not joining:
        return _error(402, "UPGRADE_REQUIRED", "ORION isn’t on your account. Get ORION Basic or Pro, or an AakaarIO plan that includes it.")
    if sso.ORION_SSO_PRIVATE_KEY and not _crm_reachable():
        return _error(503, "CRM_OFFLINE", f"ORION’s CRM app isn’t answering at {ORION_WEB_URL}. Start it, then try again.")
    if joining:
        grants = {"plan": MEMBER_PLAN}
    else:
        level = access["level"]
        plan_gives = ORION_ENTITLEMENTS[level]
        ours = {"max_users": access["max_users"] or plan_gives["max_users"],
                "nova_queries": plan_gives["nova_queries"] + access["nova_extra"],
                "automation": plan_gives["automation"] or access["runs_extra"] > 0,
                "automation_runs": plan_gives["automation_runs"] + access["runs_extra"]}
        grants = {"plan": level, "entitlements": {**plan_gives, **ours, "plan": level},
                  "plan_expires_at": access["until"], "workspace": _workspace(session, uid)}
    try:
        token = sso.handoff_token(
            uid=uid, email=current["email"], name=_profile(session, current)["name"],
            **grants,
        )
    except sso.SSONotConfigured:
        log.warning("ORION hand-off requested but ORION_SSO_PRIVATE_KEY is not set")
        return _error(503, "NOT_CONFIGURED", "The CRM isn’t connected on this server yet.")
    return {"redirect": f"{ORION_WEB_URL}/sso#token={token}"}


class VerifyIn(BaseModel):
    code: str = Field(min_length=6, max_length=12)


def _me(session: Session, current: dict) -> User | None:
    return session.exec(select(User).where(User.email == current["email"])).first()


@orionAPI.get("/verify")
def verify_status(current: CurrentUser, session: SessionDep):
    """Can this account confirm it's them with a 2FA code yet?"""
    user = _me(session, current)
    return {"uid": current["uid"], "email": current["email"], "twofa": bool(user and user.twofa_confirmed)}


@orionAPI.post("/verify")
@limiter.limit("5/minute")
def verify(request: Request, body: VerifyIn, current: CurrentUser, session: SessionDep):
    """A correct 2FA code -> back to ORION's vault with a one-minute, single-use proof."""
    user = _me(session, current)
    if user is None or not user.twofa_confirmed:
        return _error(409, "TWOFA_OFF", "Set up two-step verification first.")
    if not verify2FAcode(str(user.uid), body.code.replace(" ", ""), session):
        return _error(422, "TOTP_INVALID", "That code isn’t right. Codes change every 30 seconds.")
    try:
        token = sso.step_up_token(str(user.uid))
    except sso.SSONotConfigured:
        return _error(503, "NOT_CONFIGURED", "The CRM isn’t connected on this server yet.")
    return {"redirect": f"{ORION_WEB_URL}/vault#verified={token}"}


class CalendarIn(BaseModel):
    """A meeting invite or cancellation. Only iCalendar text is accepted, so the
    relay can't be used to send any other kind of file."""

    method: Literal["REQUEST", "CANCEL"]
    ics: str = Field(min_length=30, max_length=50_000)

    @field_validator("ics")
    @classmethod
    def _is_icalendar(cls, value: str) -> str:
        text = value.strip()
        if not (text.startswith("BEGIN:VCALENDAR") and text.endswith("END:VCALENDAR")):
            raise ValueError("not an iCalendar file")
        return value


class MailIn(BaseModel):
    to: EmailStr
    subject: str = Field(min_length=1, max_length=200)
    text: str = Field(min_length=1, max_length=20_000)
    html: str | None = Field(default=None, max_length=200_000)
    calendar: CalendarIn | None = None


@orionAPI.post("/mail", status_code=202)
@limiter.limit("300/minute")
async def mail(request: Request, body: MailIn):
    """Send one email for ORION. Only ORION's servers hold the secret."""
    secret = ORION_MAIL_SECRET
    if not secret:
        return _error(503, "NOT_CONFIGURED", "The ORION mail relay isn't set up on this server.")
    given = request.headers.get("authorization", "")
    if not given.startswith("Bearer ") or not hmac.compare_digest(
        given.removeprefix("Bearer ").encode(), secret.encode()
    ):
        return _error(401, "UNAUTHORIZED", "Not allowed.")
    subject = " ".join(body.subject.split())  # no line breaks in a header
    try:
        invite = {"calendar": (body.calendar.method, body.calendar.ics)} if body.calendar else {}
        await run_in_threadpool(
            mailer.send_email, str(body.to), subject, body.text, body.html, "ORION by AakaarIO",
            **invite,
        )
    except Exception as exc:  # the SMTP server said no, or couldn't be reached
        log.warning("ORION mail to a recipient failed: %s", type(exc).__name__)
        return _error(502, "MAIL_FAILED", "The mail server didn't accept the email.")
    return {"sent": True}


def install(app: FastAPI) -> None:
    app.include_router(orionAPI)
