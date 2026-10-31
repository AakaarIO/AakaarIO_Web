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

from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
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
    """The user's billing account; created on Start (with its one-time credits).
    Safe when a new user's first requests arrive together: the account and its
    welcome grant commit together, and a request that loses the race reads the
    winner's account instead of failing (one grant, never two)."""
    with session() as s:
        acc = s.get(BillingAccount, user_id)
        if acc:
            return _lapse(s, acc)
    from app.ace import wallet as ace_wallet

    ace_wallet.ensure_wallet(user_id)
    with session() as s:
        acc = BillingAccount(user_id=user_id, plan_id="start", price_book_version=pb.VERSION)
        try:
            s.add(acc)
            s.flush()  # a concurrent first request loses here, before any credit moves
            ace_wallet.grant(s, user_id, pb.PLANS["start"]["credits"]["amount"], idempotency_key=f"trial:{user_id}",
                             source="trial", note="Start: one-time trial credits", plan_id="start")
            s.commit()
            return acc
        except IntegrityError:
            s.rollback()
    with session() as s:
        return s.get(BillingAccount, user_id)


def lock_user(s: Session, user_id: str) -> None:
    """Serialise this user's money changes for the rest of the transaction: a no-op
    write to their billing row takes a row lock (Postgres) or the write lock
    (SQLite) *before* anything is read, so check-then-write sequences can't
    interleave across requests or workers."""
    s.execute(update(BillingAccount).where(BillingAccount.user_id == user_id).values(user_id=BillingAccount.user_id))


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

    events.subscription_changed(s, acc.user_id, plan_id="start", mrr_inr=0)  # ORION: the deal lapsed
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
    """Available credits (ACE wallet; reserved credits are not spendable)."""
    from app.ace import wallet as ace_wallet

    return int(ace_wallet.run(ace_wallet.balance, user_id)["available"])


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


def record_usage(user_id: str, task_id: str | None, credits: int, model_mix: dict | None = None, cost_inr: float | None = None) -> CreditEvent:
    """Legacy direct debit (kept for existing callers): AI tasks settle through
    ACE (app/ace/engine.py) instead. Atomic — never below zero — and charges a
    task once: a repeated report for the same task_id returns the first charge."""
    if credits <= 0:
        raise BillingError("BAD_USAGE", "Usage must be a positive number of credits.")
    from uuid import uuid4

    from app.ace import wallet as ace_wallet
    from app.ace.errors import InsufficientCredits

    acc = account(user_id)
    key = f"usage:{user_id}:{task_id}" if task_id else f"usage:{uuid4().hex}"
    try:
        return ace_wallet.run(lambda s: ace_wallet.apply(
            s, user_id, ace_wallet.USAGE, ace_wallet.Move(available=-credits, consumed=credits), idempotency_key=key,
            task_id=task_id, plan_id=acc.plan_id, model_mix=model_mix, cost_inr=cost_inr))
    except InsufficientCredits:
        raise BillingError("NO_CREDITS", "Not enough credits for this task.", 402) from None


def ledger(user_id: str, limit: int = 50) -> list[dict]:
    with session() as s:
        rows = s.exec(select(CreditEvent).where(CreditEvent.user_id == user_id).order_by(CreditEvent.id.desc()).limit(limit)).all()
    return [{"kind": r.kind, "credits": r.credits, "reserved_delta": r.reserved_delta, "balance_after": r.balance_after,
             "task_id": r.task_id, "estimate": [r.estimate_min, r.estimate_max] if r.kind == "estimate" else None,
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


DEDUPE_WINDOW = timedelta(minutes=10)


def _store_inquiry(data: dict, user_id: str | None) -> tuple[PricingInquiry, bool]:
    """Store a request once: the same request (email, kind, plan, items) sent again within
    10 minutes — a double-click, a second tab, a retry — returns the first one.
    (row, created)"""
    from app.core import dblock

    email = (data.get("email") or "").strip().lower()
    with session() as s:
        dblock.lock(s, f"inquiry:{email}", PricingInquiry.__tablename__)
        recent = s.exec(select(PricingInquiry).where(PricingInquiry.email == data.get("email"), PricingInquiry.kind == data["kind"],
                                                     PricingInquiry.plan_id == data.get("plan_id"),
                                                     PricingInquiry.created_at >= _now() - DEDUPE_WINDOW)).all()
        same = next((r for r in recent if sorted(r.interests or []) == sorted(data.get("interests") or [])), None)
        if same:
            s.expunge(same)
            s.rollback()
            return same, False
        row = PricingInquiry(price_book_version=pb.VERSION, user_id=user_id, **data)
        s.add(row)
        s.commit()
        s.refresh(row)
        return row, True


def create_inquiry(data: dict, user_id: str | None = None) -> PricingInquiry:
    if data["kind"] in ADDON_KINDS:
        target = _addon_inquiry_target(data)
        if data["kind"] == "addon_quote" and not data.get("company"):
            raise BillingError("COMPANY_REQUIRED", "Tell us your company name so we can size the configuration.")
        row, created = _store_inquiry(data, user_id)
        if created:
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
    row, created = _store_inquiry(data, user_id)
    if created:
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
