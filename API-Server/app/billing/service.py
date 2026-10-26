"""Entitlements, the credit ledger, plan requests and the margin guardrail.

Entitlements are resolved at request time from the account's plan and its
price-book version — agents and screens ask `entitlements(user)` / `can(...)`
instead of checking plan names themselves.
"""

from __future__ import annotations

import logging
import os
import threading
from datetime import datetime, timedelta

from sqlmodel import Session, func, select

from app.models import engine

from . import pricebook as pb
from .economics import MARGIN_GUARDRAIL
from .models import BillingAccount, CreditEvent, EntitlementEvent, PlanTerm, PricingInquiry, _now

log = logging.getLogger("aakaario.billing")


class BillingError(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


def session() -> Session:
    return Session(engine, expire_on_commit=False)


# ── accounts & entitlements ───────────────────────────────────────────────
def account(user_id: str) -> BillingAccount:
    """The user's billing account; created on Start (with its one-time credits)."""
    with session() as s:
        acc = s.get(BillingAccount, user_id)
        if acc:
            return _lapse(s, acc)
        acc = BillingAccount(user_id=user_id, plan_id="start", price_book_version=pb.VERSION)
        s.add(acc)
        s.add(CreditEvent(user_id=user_id, kind="grant", credits=pb.PLANS["start"]["credits"]["amount"], plan_id="start", note="Start: one-time trial credits"))
        s.commit()
        return acc


def _lapse(s: Session, acc: BillingAccount) -> BillingAccount:
    """A plan bought online runs to the end of its last paid term, stays on for a
    short grace period, then falls back to Start. Plans without terms (set by our
    team or a contract) are left alone."""
    term = s.exec(select(PlanTerm).where(PlanTerm.user_id == acc.user_id, PlanTerm.status == "active")
                  .order_by(PlanTerm.period_end.desc())).first()
    if not term or term.plan_id != acc.plan_id:
        return acc
    now = _now()
    if now < term.period_end:
        return acc
    if now < term.period_end + timedelta(days=pb.PLAN_GRACE_DAYS):
        if acc.status == "active":
            acc.status, acc.updated_at = "grace", now
            s.add(acc)
            s.commit()
        return acc
    for t in s.exec(select(PlanTerm).where(PlanTerm.user_id == acc.user_id, PlanTerm.status == "active")).all():
        t.status = "expired"
        s.add(t)
    s.add(EntitlementEvent(user_id=acc.user_id, kind="plan_lapse", detail={"from": acc.plan_id, "to": "start", "ended": term.period_end.isoformat()}))
    acc.plan_id, acc.status, acc.updated_at = "start", "active", now
    s.add(acc)
    from app.services import events

    events.subscription_changed(s, acc.user_id, plan_id="start", mrr_inr=0)
    s.commit()
    log.info("plan lapsed to Start for %s", acc.user_id)
    return acc


def entitlements(user_id: str) -> dict:
    acc = account(user_id)
    plan = pb.PLANS[acc.plan_id]
    feats = {f["id"]: f["values"][acc.plan_id] for f in pb.FEATURES}
    return {
        "plan": acc.plan_id,
        "plan_name": plan["name"],
        "status": acc.status,
        "price_book_version": acc.price_book_version,
        "credits": {"balance": balance(user_id), "allowance": plan["credits"]["amount"], "period": plan["credits"]["period"], "rollover": plan["rollover"]},
        "live_apps": plan["live_apps"],
        "features": feats,
        "addons_eligible": [a["id"] for a in pb.ADDONS if acc.plan_id in a.get("eligible", [])],
    }


def can(user_id: str, feature: str) -> bool:
    """True when the feature is usable on the user's plan (included or limited)."""
    acc = account(user_id)
    if acc.status in ("read_only", "suspended"):
        return False
    row = next((f for f in pb.FEATURES if f["id"] == feature), None)
    if not row:
        raise BillingError("UNKNOWN_FEATURE", f"Unknown feature {feature}.", 404)
    return row["values"][acc.plan_id]["state"] in ("included", "limited")


# ── the append-only credit ledger ─────────────────────────────────────────
def balance(user_id: str) -> int:
    with session() as s:
        total = s.exec(select(func.coalesce(func.sum(CreditEvent.credits), 0)).where(CreditEvent.user_id == user_id, CreditEvent.kind != "estimate")).one()
    return int(total or 0)


def record_estimate(user_id: str, task_id: str, low: int, high: int) -> CreditEvent:
    """Boss Agent's range, shown before a task runs. Doesn't move the balance."""
    if not (0 <= low <= high):
        raise BillingError("BAD_ESTIMATE", "Estimate range must be 0 ≤ low ≤ high.")
    acc = account(user_id)
    with session() as s:
        ev = CreditEvent(user_id=user_id, kind="estimate", credits=0, task_id=task_id, estimate_min=low, estimate_max=high, plan_id=acc.plan_id)
        s.add(ev)
        s.commit()
        return ev


def record_usage(user_id: str, task_id: str, credits: int, model_mix: dict | None = None, cost_inr: float | None = None) -> CreditEvent:
    """Actual credits used by a finished task. Refuses to go below zero."""
    if credits <= 0:
        raise BillingError("BAD_USAGE", "Usage must be a positive number of credits.")
    acc = account(user_id)
    if balance(user_id) < credits:
        raise BillingError("NO_CREDITS", "Not enough credits for this task.", 402)
    with session() as s:
        ev = CreditEvent(user_id=user_id, kind="usage", credits=-credits, task_id=task_id, model_mix=model_mix, cost_inr=cost_inr, plan_id=acc.plan_id)
        s.add(ev)
        s.commit()
        return ev


def ledger(user_id: str, limit: int = 50) -> list[dict]:
    with session() as s:
        rows = s.exec(select(CreditEvent).where(CreditEvent.user_id == user_id).order_by(CreditEvent.id.desc()).limit(limit)).all()
    return [{"kind": r.kind, "credits": r.credits, "task_id": r.task_id, "estimate": [r.estimate_min, r.estimate_max] if r.kind == "estimate" else None,
             "plan": r.plan_id, "note": r.note, "at": r.at.isoformat()} for r in rows]


# ── margin guardrail (docx §18) ───────────────────────────────────────────
def margin_alerts(now: datetime | None = None, threshold: float = MARGIN_GUARDRAIL) -> list[dict]:
    """Self-serve accounts whose trailing 30-day margin (plan price vs measured
    model cost in the ledger) is below the threshold."""
    since = (now or _now()) - timedelta(days=30)
    with session() as s:
        rows = s.exec(select(CreditEvent.user_id, CreditEvent.plan_id, func.sum(CreditEvent.cost_inr))
                      .where(CreditEvent.kind == "usage", CreditEvent.at >= since, CreditEvent.cost_inr.is_not(None))
                      .group_by(CreditEvent.user_id, CreditEvent.plan_id)).all()
    alerts = []
    for user_id, plan_id, cost in rows:
        price = pb.PLANS.get(plan_id, {}).get("price", {}).get("INR") or 0
        if plan_id not in pb.SELF_SERVE + ["max"] or price <= 0:
            continue
        margin = (price - float(cost or 0)) / price
        if margin < threshold:
            alerts.append({"user_id": user_id, "plan": plan_id, "cost_inr": round(float(cost), 2), "price_inr": price, "margin": round(margin, 4)})
    return alerts


# ── plan requests, waitlist, sales quotes, add-on quotes & requests ─────────────────────────────────
KIND_FOR_ACTION = {"request_access": "request_access", "waitlist": "waitlist", "sales": "sales"}


ADDON_KINDS = ("addon_quote", "addon_request")


def _addon_inquiry_target(data: dict) -> dict:
    """Add-on quotes (Data Belt) and purchase requests name add-ons, not a plan."""
    by_id = {a["id"]: a for a in pb.ADDONS}
    ids = list(dict.fromkeys(data.get("interests") or []))
    if not ids or any(i not in by_id for i in ids):
        raise BillingError("UNKNOWN_ADDON", "Name the add-ons this request is for.", 404)
    quote = [by_id[i]["billing"] == "quote" for i in ids]
    if data["kind"] == "addon_quote" and not all(quote):
        raise BillingError("WRONG_FLOW", "Only Data Belt configurations are quoted — the others are bought directly.")
    if data["kind"] == "addon_request" and any(quote):
        raise BillingError("WRONG_FLOW", "Data Belt is quoted — use Configure.")
    data["interests"] = ids
    data["plan_id"] = "addons"
    return {"name": ", ".join(by_id[i]["name"] for i in ids)}


def create_inquiry(data: dict, user_id: str | None = None) -> PricingInquiry:
    if data["kind"] in ADDON_KINDS:
        target = _addon_inquiry_target(data)
        if data["kind"] == "addon_quote" and not data.get("company"):
            raise BillingError("COMPANY_REQUIRED", "Tell us your company name so we can size the configuration.")
        row = PricingInquiry(price_book_version=pb.VERSION, user_id=user_id, **data)
        with session() as s:
            s.add(row)
            s.commit()
        _notify_sales(row, target)
        return row
    plan = pb.PLANS.get(data["plan_id"])
    if not plan:
        raise BillingError("UNKNOWN_PLAN", "That plan doesn't exist.", 404)
    expected = KIND_FOR_ACTION.get(plan["cta"]["action"])
    if expected != data["kind"]:
        raise BillingError("WRONG_FLOW", f"{plan['name']} uses the {plan['cta']['label']!r} flow.")
    if data["kind"] == "sales" and not data.get("company"):
        raise BillingError("COMPANY_REQUIRED", "Tell us your company name so we can prepare a quote.")
    row = PricingInquiry(price_book_version=pb.VERSION, user_id=user_id, **data)
    with session() as s:
        s.add(row)
        s.commit()
    _notify_sales(row, plan)
    return row


def _notify_sales(row: PricingInquiry, plan: dict) -> None:
    """Email the sales inbox when one is configured. Never blocks the request."""
    to = os.getenv("SALES_EMAIL")
    if not to or not os.getenv("SMTP_HOST"):
        return
    body = (f"New {row.kind.replace('_', ' ')} — {plan['name']} ({row.currency}, {row.interval})\n\n"
            f"Name: {row.name}\nEmail: {row.email}\nCompany: {row.company or '—'}\nTeam size: {row.team_size or '—'}\n"
            f"Interests: {', '.join(row.interests or []) or '—'}\n\n{row.message or ''}\n\nPrice book {row.price_book_version} · inquiry #{row.id}")

    def send():
        try:
            from app.core.email import send_email

            send_email(to, f"[AakaarIO pricing] {plan['name']} — {row.kind.replace('_', ' ')}", body)
        except Exception:  # noqa: BLE001
            log.exception("sales notification failed")

    threading.Thread(target=send, daemon=True).start()
