# app/api/billing.py
# ORION plans, trial and Razorpay checkout.
#
#   GET  /api/v1/app/billing/plans       public: catalog for the pricing page
#   GET  /api/v1/app/billing/me          the caller's plan, status, entitlements
#   POST /api/v1/app/billing/trial       14-day ORION trial, once per account, no card
#   POST /api/v1/app/billing/select-plan {plan, cycle, currency} choose a plan now; payment can follow
#   POST /api/v1/app/billing/checkout    {plan, cycle, currency} -> Razorpay subscription
#   POST /api/v1/app/billing/verify      Checkout success callback (signature-checked)
#   POST /api/v1/app/billing/webhook     Razorpay events (signature-checked, idempotent)
#   POST /api/v1/app/billing/cancel      cancel at the end of the paid period
#   POST /api/v1/app/billing/demo-confirm  local demo checkout only (never in production)

import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Header, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from app.core.config import limiter, user_or_ip
from app.core.deps import CurrentUser
from app.models import SessionDep, engine, get_user_by_id
from app.models.user import BillingEvent, Plan, User
from app.services import billing
from app.services.outbox import emit

log = logging.getLogger("aakaario.api.billing")

billingAPI = APIRouter(prefix="/api/v1/app/billing", tags=["Billing (ORION plans)"])


class CheckoutRequest(BaseModel):
    plan: Literal["orion_basic", "orion_pro"]
    cycle: Literal["monthly", "annual"] = "monthly"
    currency: Literal["INR", "USD"] = "INR"


class SelectPlanRequest(BaseModel):
    plan: Literal["orion_basic", "orion_pro"]
    cycle: Literal["monthly", "annual"] = "monthly"
    currency: Literal["INR", "USD"] = "INR"


class VerifyRequest(BaseModel):
    razorpay_payment_id: str = Field(min_length=4, max_length=64)
    razorpay_subscription_id: str = Field(min_length=4, max_length=64)
    razorpay_signature: str = Field(min_length=16, max_length=128)


class DemoConfirm(BaseModel):
    checkout_token: str = Field(min_length=10, max_length=64)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _status(user: User) -> dict:
    exp = user.plan_expires_at
    if exp is not None and exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    return {
        "plan": user.plan,
        "plan_name": billing.PLANS.get(user.plan, {}).get("name")
        or {"orion_trial": "ORION trial", "premium": "ORION Pro"}.get(user.plan, "Builder (free)"),
        "crm": billing.has_crm(user.plan, user.plan_expires_at) or bool(user.is_admin),
        "expires_at": exp.isoformat() if exp else None,
        "cycle": user.billing_cycle,
        "currency": user.billing_currency,
        "trial_available": not user.orion_trial_used and user.plan not in billing.CRM_PLANS,
        "subscribed": bool(user.billing_subscription_id),
        # A plan chosen without payment: usable until plan_expires_at, then needs payment.
        "payment_pending": user.plan in billing.PLANS and not user.billing_subscription_id,
        "entitlements": billing.entitlements_for(user.plan),
        "provider": billing.provider_name(),
    }


def _apply_plan(session: Session, user: User, *, plan: str, until: Optional[datetime], cycle: Optional[str] = None,
                currency: Optional[str] = None, subscription_id: Optional[str] = None, status: str = "active") -> None:
    """Change the plan and tell Orion in the same transaction (the CRM deal's value = MRR)."""
    user.plan = plan
    user.plan_expires_at = until
    if cycle:
        user.billing_cycle = cycle
    if currency:
        user.billing_currency = currency
    if subscription_id:
        user.billing_subscription_id = subscription_id
    session.add(user)
    monthly_inr = billing.PLANS.get(plan, {}).get("price", {}).get("INR", 0)
    emit(session, "subscription.changed", tenant_key=str(user.uid), subject=("user", str(user.uid)),
         payload={"plan": plan, "status": status, "cycle": cycle or user.billing_cycle,
                  "currency": currency or user.billing_currency, "mrr_inr": monthly_inr,
                  "expires_at": until.isoformat() if until else None})


@billingAPI.get("/plans")
def plans():
    return billing.catalog()


@billingAPI.get("/me")
def my_billing(current: CurrentUser, session: SessionDep):
    user = get_user_by_id(current["uid"], session)
    if user is None:
        raise HTTPException(status_code=401, detail="Unauthorized")
    return _status(user)


@billingAPI.post("/trial")
@limiter.limit("5/minute", key_func=user_or_ip)
def start_trial(request: Request, current: CurrentUser, session: SessionDep):
    user = get_user_by_id(current["uid"], session)
    if user is None:
        raise HTTPException(status_code=401, detail="Unauthorized")
    if user.orion_trial_used or user.plan in billing.CRM_PLANS:
        raise HTTPException(status_code=409, detail="The free trial has already been used on this account")
    user.orion_trial_used = True
    _apply_plan(session, user, plan=Plan.ORION_TRIAL.value, until=_now() + timedelta(days=billing.TRIAL_DAYS),
                status="trialing")
    session.commit()
    session.refresh(user)
    return _status(user)


@billingAPI.post("/select-plan")
@limiter.limit("10/minute", key_func=user_or_ip)
def select_plan(request: Request, body: SelectPlanRequest, current: CurrentUser, session: SessionDep):
    """
    Choose an ORION plan without paying yet. The plan is stored on the account
    and its entitlements apply straight away, for one trial period; payment
    (checkout / webhook) later makes it a subscription and clears the expiry.
    """
    user = get_user_by_id(current["uid"], session)
    if user is None:
        raise HTTPException(status_code=401, detail="Unauthorized")
    if user.billing_subscription_id:
        raise HTTPException(status_code=409, detail="This account already has a paid subscription")
    _apply_plan(session, user, plan=body.plan, until=_now() + timedelta(days=billing.TRIAL_DAYS),
                cycle=body.cycle, currency=body.currency, status="selected")
    session.commit()
    session.refresh(user)
    return _status(user)


@billingAPI.post("/checkout")
@limiter.limit("10/minute", key_func=user_or_ip)
def checkout(request: Request, body: CheckoutRequest, current: CurrentUser):
    price = billing.price_for(body.plan, body.cycle, body.currency)
    try:
        if billing.razorpay_configured():
            session_info = billing.create_subscription(uid=current["uid"], email=current["email"], plan=body.plan,
                                                       cycle=body.cycle, currency=body.currency)
        elif billing.demo_enabled():
            session_info = billing.create_demo_checkout(uid=current["uid"], plan=body.plan, cycle=body.cycle,
                                                        currency=body.currency)
        else:
            raise billing.BillingError("Payments are not configured on this server yet.")
    except billing.BillingError as e:
        return JSONResponse(status_code=503, content={"error": str(e)})
    return {**session_info, "price": price, "plan_name": billing.PLANS[body.plan]["name"],
            "prefill": {"email": current["email"], "name": current.get("fullname") or ""}}


@billingAPI.post("/verify")
@limiter.limit("10/minute", key_func=user_or_ip)
def verify(request: Request, body: VerifyRequest, current: CurrentUser, session: SessionDep):
    """Checkout's success callback. Activates immediately so the user is not
    left waiting for the webhook; the webhook remains the source of truth for
    renewals and cancellations."""
    if not billing.verify_checkout_signature(body.razorpay_payment_id, body.razorpay_subscription_id,
                                             body.razorpay_signature):
        raise HTTPException(status_code=400, detail="Payment could not be verified")
    user = get_user_by_id(current["uid"], session)
    if user is None:
        raise HTTPException(status_code=401, detail="Unauthorized")
    sub = _fetch_subscription_notes(body.razorpay_subscription_id)
    if sub.get("uid") != str(user.uid):
        raise HTTPException(status_code=400, detail="This payment belongs to another account")
    cycle = sub.get("cycle", "monthly")
    _apply_plan(session, user, plan=sub["plan"], until=billing.period_end(cycle), cycle=cycle,
                currency=sub.get("currency"), subscription_id=body.razorpay_subscription_id)
    session.commit()
    session.refresh(user)
    return _status(user)


def _fetch_subscription_notes(subscription_id: str) -> dict:
    with billing._rzp() as client:  # noqa: SLF001 - same module family
        r = client.get(f"/subscriptions/{subscription_id}")
    if r.status_code >= 300:
        raise HTTPException(status_code=502, detail="Could not confirm the subscription with Razorpay")
    notes = r.json().get("notes") or {}
    if notes.get("plan") not in billing.PLANS:
        raise HTTPException(status_code=400, detail="Unknown plan on this subscription")
    return notes


@billingAPI.post("/demo-confirm")
def demo_confirm(body: DemoConfirm, current: CurrentUser, session: SessionDep):
    if not billing.demo_enabled():
        raise HTTPException(status_code=404, detail="Not found")
    item = billing.take_demo_checkout(body.checkout_token, current["uid"])
    if item is None:
        raise HTTPException(status_code=400, detail="This checkout expired; please start again")
    user = get_user_by_id(current["uid"], session)
    assert user is not None
    _apply_plan(session, user, plan=item["plan"], until=billing.period_end(item["cycle"]), cycle=item["cycle"],
                currency=item["currency"], subscription_id=f"demo_{body.checkout_token[:12]}")
    session.commit()
    session.refresh(user)
    return _status(user)


@billingAPI.post("/cancel")
def cancel(current: CurrentUser, session: SessionDep):
    user = get_user_by_id(current["uid"], session)
    if user is None or not user.billing_subscription_id:
        raise HTTPException(status_code=400, detail="There is no active subscription")
    if billing.razorpay_configured() and not user.billing_subscription_id.startswith("demo_"):
        try:
            billing.cancel_subscription(user.billing_subscription_id)
        except billing.BillingError as e:
            raise HTTPException(status_code=502, detail=str(e))
    # Access continues until the paid period ends.
    emit(session, "subscription.changed", tenant_key=str(user.uid), subject=("user", str(user.uid)),
         payload={"plan": user.plan, "status": "cancelled", "expires_at":
                  user.plan_expires_at.isoformat() if user.plan_expires_at else None})
    user.billing_subscription_id = None
    session.add(user)
    session.commit()
    return _status(user)


_ACTIVE = {"subscription.activated", "subscription.charged", "subscription.resumed", "subscription.authenticated"}
_ENDING = {"subscription.cancelled", "subscription.completed", "subscription.halted", "subscription.paused"}


@billingAPI.post("/webhook")
async def webhook(request: Request, x_razorpay_signature: Optional[str] = Header(default=None),
                  x_razorpay_event_id: Optional[str] = Header(default=None)):
    body = await request.body()
    if not billing.verify_webhook_signature(body, x_razorpay_signature):
        return JSONResponse(status_code=401, content={"error": "invalid signature"})
    try:
        event = json.loads(body)
    except ValueError:
        return JSONResponse(status_code=400, content={"error": "invalid json"})

    etype = str(event.get("event", ""))
    sub = ((event.get("payload") or {}).get("subscription") or {}).get("entity") or {}
    notes = sub.get("notes") or {}
    uid = notes.get("uid")
    event_id = x_razorpay_event_id or f"{etype}:{sub.get('id')}:{sub.get('paid_count')}:{sub.get('current_end')}"

    with Session(engine) as session:
        session.add(BillingEvent(event_id=event_id[:64], event_type=etype[:64], user_uid=uid))
        try:
            session.flush()
        except IntegrityError:
            return {"status": "duplicate"}

        user = get_user_by_id(uid, session) if uid else None
        if user is None or notes.get("plan") not in billing.PLANS:
            session.commit()
            return {"status": "ignored"}

        until = datetime.fromtimestamp(int(sub["current_end"]), tz=timezone.utc) if sub.get("current_end") else None
        if etype in _ACTIVE:
            _apply_plan(session, user, plan=notes["plan"], until=until or billing.period_end(notes.get("cycle", "monthly")),
                        cycle=notes.get("cycle"), currency=notes.get("currency"), subscription_id=sub.get("id"))
        elif etype in _ENDING:
            # Keep access until the end of what was paid for, then it lapses.
            _apply_plan(session, user, plan=user.plan, until=until or _now(), status=etype.split(".")[1])
            user.billing_subscription_id = None
            session.add(user)
        session.commit()
    return {"status": "processed", "event": etype}
