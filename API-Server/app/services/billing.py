# app/services/billing.py
# ORION (the CRM) plans, entitlements and Razorpay subscriptions.
#
# Plans and prices follow the ORION pricing sheet (Sep 2026):
#   ORION Basic  ₹8,000/mo · $99   10 users (+₹700/user, max 25)
#   ORION Pro    ₹20,000/mo · $259 20 users (+₹900/user, max 60)
# INR prices are ex-GST (18% GST is added at charge time); USD is export (no
# GST). Annual billing is 20% off. A 14-day trial (no card) gives Basic.
# Above 60 users / SLA / Data Belt at scale -> Aakaario Enterprise (sales).
#
#   python -m app.services.billing create-razorpay-plans
#       creates the 8 Razorpay plans (2 plans x monthly/annual x INR/USD) and
#       prints the RAZORPAY_PLAN_* lines for .env

import hashlib
import hmac
import json
import logging
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Literal, Optional

import httpx

log = logging.getLogger("aakaario.billing")

Cycle = Literal["monthly", "annual"]
Currency = Literal["INR", "USD"]

GST_RATE = 0.18
ANNUAL_DISCOUNT = 0.20
TRIAL_DAYS = 14

# The single source of truth for what each plan includes. The pricing page,
# the SSO entitlement claims and Orion's enforcement all read this.
PLANS: dict[str, dict[str, Any]] = {
    "orion_basic": {
        "name": "ORION Basic",
        "tagline": "Small sales teams replacing spreadsheets and WhatsApp follow-ups",
        "price": {"INR": 8000, "USD": 99},
        "users_included": 10, "extra_user": {"INR": 700, "USD": 9}, "max_users": 25,
        "entitlements": {
            "crm": True, "pipelines": "single", "reports": "basic",
            "nova_queries": 500, "workforce_seats": 10, "intelligence": "basic",
            "automation": False, "automation_runs": 0,
            "connectors": ["git"], "google_workspace": False, "microsoft_365": False,
            "api": "limited", "data_export": True, "dpdp_tools": True,
            "support": "Email, 24h response",
        },
        "highlights": [
            "Leads, contacts, companies, deals, pipeline, tasks, activities",
            "Reports and dashboards (standard)",
            "Nova AI Basic — 500 queries/month",
            "10 workforce seats",
            "Git connector (others as add-ons)",
            "Data export, India consent & erasure tools (DPDP)",
            "Email support, 24h response",
        ],
    },
    "orion_pro": {
        "name": "ORION Pro",
        "tagline": "Growing teams that need automation and Google/Microsoft workflows",
        "price": {"INR": 20000, "USD": 259},
        "users_included": 20, "extra_user": {"INR": 900, "USD": 12}, "max_users": 60,
        "entitlements": {
            "crm": True, "pipelines": "multiple", "reports": "advanced",
            "nova_queries": 2000, "workforce_seats": 20, "intelligence": "pro",
            "automation": True, "automation_runs": 10000,
            "connectors": ["git", "google_workspace", "microsoft_365"], "google_workspace": True,
            "microsoft_365": True, "api": "full", "data_export": True, "dpdp_tools": True,
            "support": "Priority chat, 4 business hours",
        },
        "highlights": [
            "Everything in Basic",
            "Multiple pipelines, stage rules, forecasting",
            "Workflow automation — 10,000 runs/month",
            "API and webhooks",
            "Google Workspace (Gmail, Calendar, Drive) and Microsoft 365",
            "Nova AI Pro — 2,000 queries/month",
            "20 workforce seats",
            "Priority chat, 4-business-hour response",
        ],
    },
}
TRIAL_PLAN = "orion_trial"
CRM_PLANS = {"orion_basic", "orion_pro", TRIAL_PLAN, "premium"}  # "premium": legacy alias of Pro

ADD_ONS = [
    {"name": "Nova AI Pro (upgrade)", "price": "₹1,000/mo", "detail": "+1,000 queries; Pro-grade model blend", "for": "Basic"},
    {"name": "Nova AI Max (upgrade)", "price": "₹2,500/mo", "detail": "+2,000 queries; ₹1.50/query over", "for": "Pro"},
    {"name": "Workforce seat packs", "price": "₹1,000 / ₹2,000 / ₹3,000", "detail": "+10 / +25 / +50 seats", "for": "Basic, Pro"},
    {"name": "Intelligence Pro / Max", "price": "₹599 / ₹999 per month", "detail": "10–15 reports / unlimited (fair use)", "for": "Basic / Pro"},
    {"name": "Automation pack", "price": "₹1,499/mo", "detail": "10,000 workflow runs", "for": "Basic (Pro includes one)"},
    {"name": "Storage optimisation", "price": "₹599 / ₹999 / ₹1,799 per month", "detail": "Basic / Pro / Max", "for": "Basic, Pro"},
    {"name": "Connector — standard / premium", "price": "₹499 / ₹999 per connector", "detail": "Slack, Notion · Jira, Salesforce, Tally-class APIs", "for": "Basic, Pro"},
    {"name": "MCP connector", "price": "from ₹499", "detail": "Model Context Protocol connections", "for": "Basic, Pro"},
    {"name": "WhatsApp Business connector", "price": "₹999/mo + Meta fees at cost +15%", "detail": "Inbox, templates, campaigns", "for": "Basic, Pro"},
    {"name": "Data Belt", "price": "from ₹25,000/mo", "detail": "Ingestion, transformation, warehouse; scoped per volume", "for": "Pro"},
]


def entitlements_for(plan: str) -> dict[str, Any]:
    key = "orion_pro" if plan == "premium" else "orion_basic" if plan == TRIAL_PLAN else plan
    spec = PLANS.get(key)
    if not spec:
        return {"crm": False}
    return {**spec["entitlements"], "plan": plan, "max_users": spec["max_users"],
            "users_included": spec["users_included"]}


def has_crm(plan: str, expires_at: Optional[datetime]) -> bool:
    if plan not in CRM_PLANS:
        return False
    if expires_at is None:
        return True
    exp = expires_at if expires_at.tzinfo else expires_at.replace(tzinfo=timezone.utc)
    return exp > datetime.now(timezone.utc)


def price_for(plan: str, cycle: Cycle, currency: Currency) -> dict[str, Any]:
    """List price (what the pricing page shows) and the charge (what Razorpay bills)."""
    base = PLANS[plan]["price"][currency]
    list_price = base * 12 * (1 - ANNUAL_DISCOUNT) if cycle == "annual" else base
    gst = round(list_price * GST_RATE, 2) if currency == "INR" else 0.0
    return {"plan": plan, "cycle": cycle, "currency": currency, "list": round(list_price, 2),
            "gst": gst, "total": round(list_price + gst, 2)}


def catalog() -> dict[str, Any]:
    plans = []
    for key, spec in PLANS.items():
        plans.append({
            "id": key, "name": spec["name"], "tagline": spec["tagline"], "highlights": spec["highlights"],
            "users_included": spec["users_included"], "max_users": spec["max_users"],
            "extra_user": spec["extra_user"], "entitlements": spec["entitlements"],
            "prices": {c: {cy: price_for(key, cy, c) for cy in ("monthly", "annual")} for c in ("INR", "USD")},
        })
    return {"plans": plans, "add_ons": ADD_ONS, "trial_days": TRIAL_DAYS, "gst_rate": GST_RATE,
            "annual_discount": ANNUAL_DISCOUNT, "provider": provider_name(),
            "enterprise": "Above 60 users, SLA, SSO, audit logs or Data Belt at scale: Aakaario Enterprise."}


# ── Razorpay ────────────────────────────────────────────────────────────────
RAZORPAY_API = "https://api.razorpay.com/v1"


def _env(name: str) -> str:
    return (os.getenv(name) or "").strip()


def razorpay_configured() -> bool:
    return bool(_env("RAZORPAY_KEY_ID") and _env("RAZORPAY_KEY_SECRET"))


def demo_enabled() -> bool:
    from app.core.config import IS_PRODUCTION

    # A fake checkout must never exist in production, whatever the env says.
    return not IS_PRODUCTION and _env("BILLING_DEMO_MODE").lower() == "true"


def provider_name() -> str:
    return "razorpay" if razorpay_configured() else "demo" if demo_enabled() else "none"


def plan_env_name(plan: str, cycle: Cycle, currency: Currency) -> str:
    return f"RAZORPAY_PLAN_{plan.upper()}_{cycle.upper()}_{currency}"


class BillingError(RuntimeError):
    """User-safe billing failure."""


def _rzp() -> httpx.Client:
    return httpx.Client(base_url=RAZORPAY_API, auth=(_env("RAZORPAY_KEY_ID"), _env("RAZORPAY_KEY_SECRET")),
                        timeout=15)


def create_subscription(*, uid: str, email: str, plan: str, cycle: Cycle, currency: Currency) -> dict[str, Any]:
    plan_id = _env(plan_env_name(plan, cycle, currency))
    if not plan_id:
        raise BillingError("This plan is not available for checkout yet.")
    with _rzp() as client:
        r = client.post("/subscriptions", json={
            "plan_id": plan_id,
            "total_count": 12 if cycle == "monthly" else 3,
            "customer_notify": 1,
            "notes": {"uid": uid, "email": email, "plan": plan, "cycle": cycle, "currency": currency},
        })
    if r.status_code >= 300:
        log.error("razorpay subscription create failed: %s %s", r.status_code, r.text[:300])
        raise BillingError("The payment provider is unavailable; please try again.")
    sub = r.json()
    return {"provider": "razorpay", "key_id": _env("RAZORPAY_KEY_ID"), "subscription_id": sub["id"]}


def cancel_subscription(subscription_id: str) -> None:
    with _rzp() as client:
        r = client.post(f"/subscriptions/{subscription_id}/cancel", json={"cancel_at_cycle_end": 1})
    if r.status_code >= 300:
        raise BillingError("Could not cancel the subscription; please contact support.")


def verify_checkout_signature(payment_id: str, subscription_id: str, signature: str) -> bool:
    """Razorpay Checkout: HMAC-SHA256(key_secret, "<payment_id>|<subscription_id>")."""
    secret = _env("RAZORPAY_KEY_SECRET")
    if not secret or not signature:
        return False
    expected = hmac.new(secret.encode(), f"{payment_id}|{subscription_id}".encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)


def verify_webhook_signature(body: bytes, signature: Optional[str]) -> bool:
    secret = _env("RAZORPAY_WEBHOOK_SECRET")
    if not secret or not signature:
        return False
    expected = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)


# ── demo checkout (local only) ──────────────────────────────────────────────
# Pending demo checkouts live in Redis when it is configured: the API runs
# several worker processes, and the confirm call can land on a different one
# than the checkout did. Without Redis (single-process dev/tests) a dict does.
_DEMO_TTL_SECONDS = 15 * 60
_demo_tokens: dict[str, dict[str, Any]] = {}


def _demo_redis():
    from app.core.config import REDIS_URL

    if not REDIS_URL:
        return None
    import redis

    return redis.Redis.from_url(REDIS_URL, socket_timeout=2)


def create_demo_checkout(*, uid: str, plan: str, cycle: Cycle, currency: Currency) -> dict[str, Any]:
    token = secrets.token_urlsafe(24)
    item = {"uid": uid, "plan": plan, "cycle": cycle, "currency": currency,
            "expires": (datetime.now(timezone.utc) + timedelta(seconds=_DEMO_TTL_SECONDS)).isoformat()}
    r = _demo_redis()
    if r is not None:
        r.set(f"billing:demo:{token}", json.dumps(item), ex=_DEMO_TTL_SECONDS)
    else:
        _demo_tokens[token] = item
    return {"provider": "demo", "checkout_token": token}


def take_demo_checkout(token: str, uid: str) -> Optional[dict[str, Any]]:
    r = _demo_redis()
    if r is not None:
        raw = r.getdel(f"billing:demo:{token}")  # single use, atomic across processes
        item = json.loads(raw) if raw else None
    else:
        item = _demo_tokens.pop(token, None)
    if not item or item["uid"] != uid or datetime.fromisoformat(item["expires"]) < datetime.now(timezone.utc):
        return None
    return item


def period_end(cycle: Cycle, start: Optional[datetime] = None) -> datetime:
    start = start or datetime.now(timezone.utc)
    return start + (timedelta(days=366) if cycle == "annual" else timedelta(days=31))


# ── CLI ─────────────────────────────────────────────────────────────────────
def _create_razorpay_plans() -> None:  # pragma: no cover - talks to Razorpay
    if not razorpay_configured():
        raise SystemExit("Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET first")
    with _rzp() as client:
        for plan in PLANS:
            for cycle in ("monthly", "annual"):
                for currency in ("INR", "USD"):
                    price = price_for(plan, cycle, currency)  # type: ignore[arg-type]
                    r = client.post("/plans", json={
                        "period": "monthly" if cycle == "monthly" else "yearly", "interval": 1,
                        "item": {"name": f"{PLANS[plan]['name']} ({cycle}, {currency})",
                                 "amount": int(round(price["total"] * 100)), "currency": currency,
                                 "description": "incl. 18% GST" if currency == "INR" else "export, no GST"},
                        "notes": {"plan": plan, "cycle": cycle},
                    })
                    r.raise_for_status()
                    print(f"{plan_env_name(plan, cycle, currency)}={r.json()['id']}")  # type: ignore[arg-type]


if __name__ == "__main__":  # pragma: no cover
    import sys

    if sys.argv[1:] == ["create-razorpay-plans"]:
        _create_razorpay_plans()
    else:
        print(json.dumps(catalog(), indent=2, default=str))
