"""Add-on and credit checkout.

The flow:
  1. cart → `preview()`        validated and priced on the server
  2.      → `create_*_order()` a billing_orders row plus a Razorpay order
  3. browser pays (Checkout.js) → `verify()`, or Razorpay's webhook → `webhook()`
     With PAYMENT_PROVIDER=stripe the order gets a hosted Stripe Checkout
     Session instead; Stripe's webhook → `stripe_webhook()`, the return page →
     `confirm_stripe()`. Both re-fetch the session from Stripe before granting.
  4. all of them end in `_fulfil()`, which moves the order to `paid` once, and only
     after the payment's signature, status, amount and currency are checked.
     Only then are subscriptions activated or credits granted.

Rules enforced here, not in the browser:
  • eligibility by plan, "included in your plan", the ORION CRM requirement
  • one tier per tier group; Maintenance is one tier per app, and only on your apps
  • quantity bounds, the ORION seat cap, no duplicate active add-on
  • an identical pending cart reuses its order; an overlapping one is refused
  • credits only on published plans with a top-up rate

Every activation, renewal, change, cancellation, expiry and grant is written to
billing_entitlement_events. Prices come from the price book; amounts are in paise.
"""

from __future__ import annotations

import hashlib
import logging
import os
from datetime import timedelta

from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlmodel import func, select

from . import payments, stripe_provider
from . import pricebook as pb
from .models import AddonSubscription, BillingOrder, CreditEvent, EntitlementEvent, ProviderEvent, UsageEvent, _now
from .service import BillingError, account, session

log = logging.getLogger("aakaario.billing")

ADDON = {a["id"]: a for a in pb.ADDONS}
POLICY = pb.ADDON_POLICY
PERIOD = timedelta(days=POLICY["period_days"])
CONTRACT_ONLY = {"orion_crm": "ORION CRM"}  # granted by contract, never sold on this page
NOT_CONFIGURED = "Online payment isn't switched on yet. Send this as a purchase request and our team will set it up."


def provider() -> str:
    """Who takes payment for new orders: PAYMENT_PROVIDER=razorpay (default) | stripe."""
    return "stripe" if (os.getenv("PAYMENT_PROVIDER") or "").strip().lower() == "stripe" else "razorpay"


def payments_on() -> bool:
    if provider() == "stripe":
        return stripe_provider.mode_problem() is None
    return payments.configured()


def _plan_names(ids: list[str]) -> str:
    names = [pb.PLANS[i]["name"] for i in ids]
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " or " + names[-1]


def _apps(user_id: str) -> dict[str, str]:
    """The user's own apps (project id → name), for per-app add-ons."""
    try:
        from app.sitehost.engine import list_projects

        return {p["project_id"]: p["name"] for p in list_projects(user_id, 200)}
    except Exception:  # noqa: BLE001 — no hosting data means no apps to choose
        log.exception("could not list apps")
        return {}


def _gst(subtotal_paise: int) -> int:
    return (subtotal_paise * round(pb.GST_RATE * 100) + 50) // 100  # 18%, rounded half up to the paisa


def _rupees(paise: int) -> float:
    return paise / 100


# ── state ─────────────────────────────────────────────────────────────────
def _event(s, user_id: str, kind: str, addon_id=None, sub_id=None, order_id=None, **detail) -> None:
    s.add(EntitlementEvent(user_id=user_id, kind=kind, addon_id=addon_id, subscription_id=sub_id, order_id=order_id, detail=detail or None))


def _sweep(user_id: str) -> None:
    """Expire add-ons past their paid period and abandon stale unpaid orders."""
    now = _now()
    with session() as s:
        for sub in s.exec(select(AddonSubscription).where(AddonSubscription.user_id == user_id, AddonSubscription.status == "active",
                                                         AddonSubscription.period_end.is_not(None), AddonSubscription.period_end < now)).all():
            sub.status = "cancelled" if sub.cancel_at_period_end else "expired"
            sub.updated_at = now
            s.add(sub)
            _event(s, user_id, "expire", sub.addon_id, sub.id, reason="cancelled at period end" if sub.cancel_at_period_end else "period ended without renewal")
        stale = now - timedelta(minutes=POLICY["pending_order_minutes"])
        s.execute(update(BillingOrder).where(BillingOrder.user_id == user_id, BillingOrder.status == "created", BillingOrder.created_at < stale)
               .values(status="expired", status_note="Not paid in time"))
        s.commit()


def _active(user_id: str) -> list[AddonSubscription]:
    with session() as s:
        return list(s.exec(select(AddonSubscription).where(AddonSubscription.user_id == user_id, AddonSubscription.status == "active")).all())


def has_orion_crm(user_id: str, plan_id: str | None = None) -> bool:
    plan_id = plan_id or account(user_id).plan_id
    crm = next(f for f in pb.FEATURES if f["id"] == "crm")["values"][plan_id]["state"]
    return crm == "included" or any(s.addon_id == "orion_crm" for s in _active(user_id))


def _seats(subs) -> int:
    return sum((ADDON.get(s.addon_id, {}).get("seats") or 0) * s.quantity for s in subs)


# ── validation & pricing ──────────────────────────────────────────────────
def _conflict(active: list[AddonSubscription], a: dict, app_ids: list[str] | None) -> tuple[str, str] | None:
    """Would this line duplicate or clash with something the user already holds?"""
    if a.get("per_app"):
        for sub in active:
            if ADDON.get(sub.addon_id, {}).get("tier_group") == a["tier_group"]:
                taken = set(sub.app_ids or []) & set(app_ids or [])
                if taken:
                    return "APP_ALREADY_COVERED", f"{ADDON[sub.addon_id]['name']} already covers {len(taken)} of these apps — an app has one Maintenance tier."
        return None
    for sub in active:
        if sub.addon_id == a["id"]:
            return "ALREADY_ACTIVE", f"You already have {a['name']}. Change its quantity in Billing settings."
        if a.get("tier_group") and ADDON.get(sub.addon_id, {}).get("tier_group") == a["tier_group"]:
            return "TIER_CONFLICT", f"You have {ADDON[sub.addon_id]['name']}. Cancel it before choosing {a['name']} — one tier at a time."
    return None


def _eligible(a: dict, plan_id: str, user_id: str) -> None:
    if plan_id in a.get("included_in", []):
        raise BillingError("ALREADY_INCLUDED", f"{a['name']} is already included in {pb.PLANS[plan_id]['name']}.")
    if plan_id not in a.get("eligible", []):
        raise BillingError("NOT_ELIGIBLE", f"{a['name']} is available on {_plan_names(a['eligible'])} — you're on {pb.PLANS[plan_id]['name']}.", 403)
    if a.get("requires") == "ORION CRM" and not has_orion_crm(user_id, plan_id):
        raise BillingError("REQUIRES_ORION", f"{a['name']} works on ORION CRM data. ORION CRM is added to Max by our team — request it first.", 403)


def _validate(user_id: str, items: list[dict]) -> tuple[list[dict], str]:
    acc = account(user_id)
    if acc.status in ("read_only", "suspended"):
        raise BillingError("ACCOUNT_RESTRICTED", "Your account is restricted. Settle the open balance first.", 403)
    if not items:
        raise BillingError("EMPTY_CART", "Choose at least one add-on.")
    _sweep(user_id)
    active = _active(user_id)
    lines, seen, groups, apps_in_cart, apps = [], set(), {}, set(), None
    for it in items:
        a = ADDON.get(it.get("addon_id"))
        if not a:
            raise BillingError("UNKNOWN_ADDON", f"There's no add-on {it.get('addon_id')!r}.", 404)
        if a["id"] in seen:
            raise BillingError("DUPLICATE_LINE", f"{a['name']} is in the cart twice.")
        seen.add(a["id"])
        if a["billing"] == "quote":
            raise BillingError("QUOTE_ONLY", f"{a['name']} is priced from a workload assessment — use Configure to request a quote.")
        _eligible(a, acc.plan_id, user_id)
        app_ids = None
        if a.get("per_app"):
            app_ids = list(dict.fromkeys(it.get("app_ids") or []))
            if not app_ids:
                raise BillingError("APPS_REQUIRED", f"Choose the apps {a['name']} should cover.")
            apps = _apps(user_id) if apps is None else apps
            unknown = [x for x in app_ids if x not in apps]
            if unknown:
                raise BillingError("UNKNOWN_APP", "One of the chosen apps isn't yours or no longer exists.", 404)
            if apps_in_cart & set(app_ids):
                raise BillingError("ONE_TIER_PER_APP", "An app can have Maintenance L1 or L2, not both.")
            apps_in_cart |= set(app_ids)
            qty = len(app_ids)
        else:
            qty = int(it.get("quantity") or 1)
            cap = a.get("max_qty", 1)
            if not 1 <= qty <= cap:
                raise BillingError("BAD_QUANTITY", f"{a['name']}: choose between 1 and {cap}.")
            if a.get("tier_group"):
                if a["tier_group"] in groups:
                    raise BillingError("TIER_CONFLICT", f"Choose one of {groups[a['tier_group']]} and {a['name']}, not both.")
                groups[a["tier_group"]] = a["name"]
        clash = _conflict(active, a, app_ids)
        if clash:
            raise BillingError(clash[0], clash[1], 409)
        unit = a["price_inr"] * 100
        lines.append({"addon_id": a["id"], "name": a["name"], "quantity": qty, "unit_paise": unit, "amount_paise": unit * qty,
                      "app_ids": app_ids, "billing": "recurring", "unit": a["unit"]})
    added = sum((ADDON[x["addon_id"]].get("seats") or 0) * x["quantity"] for x in lines)
    cap = POLICY["orion_seat_cap"].get(acc.plan_id)
    if added and cap and POLICY["orion_seats_included"] + _seats(active) + added > cap:
        raise BillingError("SEAT_CAP", f"{pb.PLANS[acc.plan_id]['name']} supports up to {cap} ORION seats. Above that is Enterprise — talk to our team.", 409)
    return lines, acc.plan_id


def _summary(lines: list[dict], plan_id: str) -> dict:
    subtotal = sum(x["amount_paise"] for x in lines)
    gst = _gst(subtotal)
    return {
        "plan": plan_id,
        "price_book_version": pb.VERSION,
        "currency": "INR",
        "lines": [{**x, "unit_inr": _rupees(x["unit_paise"]), "amount_inr": _rupees(x["amount_paise"])} for x in lines],
        "recurring_inr": _rupees(sum(x["amount_paise"] for x in lines if x["billing"] == "recurring")),
        "one_time_inr": _rupees(sum(x["amount_paise"] for x in lines if x["billing"] == "one_time")),
        "subtotal_inr": _rupees(subtotal),
        "gst_inr": _rupees(gst),
        "gst_rate": pb.GST_RATE,
        "total_inr": _rupees(subtotal + gst),
        "period_days": POLICY["period_days"],
    }


def preview(user_id: str, items: list[dict]) -> dict:
    lines, plan_id = _validate(user_id, items)
    return _summary(lines, plan_id)


def _credit_lines(user_id: str, credits: int) -> tuple[list[dict], str]:
    acc = account(user_id)
    plan = pb.PLANS[acc.plan_id]
    if plan["status"] != "published" or not plan.get("topup_inr"):
        why = ("Builder's top-up rate is pending approval." if plan["status"] == "proposed"
               else "Start has no top-ups — upgrade to buy credits." if acc.plan_id == "start"
               else f"Extra credits on {plan['name']} are set in your contract.")
        raise BillingError("TOPUP_UNAVAILABLE", why, 403)
    t = pb.CREDIT_TOPUP
    if not (t["min_qty"] <= credits <= t["max_qty"]) or credits % t["step"]:
        raise BillingError("BAD_QUANTITY", f"Buy between {t['min_qty']:,} and {t['max_qty']:,} credits, in steps of {t['step']}.")
    unit = round(plan["topup_inr"] * 100)
    return [{"credits": credits, "name": f"{credits:,} extra AI credits", "quantity": credits, "unit_paise": unit, "amount_paise": unit * credits,
             "billing": "one_time", "unit": "per credit"}], acc.plan_id


def credits_preview(user_id: str, credits: int) -> dict:
    lines, plan_id = _credit_lines(user_id, credits)
    return _summary(lines, plan_id)


# ── orders ────────────────────────────────────────────────────────────────
def _cart_key(kind: str, lines: list[dict]) -> str:
    parts = sorted(f"{x.get('addon_id') or 'credits'}*{x['quantity']}@{','.join(sorted(x.get('app_ids') or []))}#{x.get('subscription_id') or ''}" for x in lines)
    return kind + ":" + hashlib.sha256("|".join(parts).encode()).hexdigest()[:40]


def _checkout_payload(o: BillingOrder, checkout_url: str | None = None) -> dict:
    """Razorpay: what Checkout.js needs. Stripe: only the hosted page's URL."""
    base = {**order_dict(o), "provider": o.provider, "provider_order_id": o.provider_order_id,
            "amount_paise": o.total_paise, "description": ", ".join(x["name"] for x in o.lines)[:250]}
    if o.provider == "stripe":
        return {**base, "checkout_url": checkout_url}
    return {**base, "key_id": payments.key_id()}


def _mark(order_id: int, status: str, note: str) -> None:
    """Move a still-unpaid order to failed/expired (never touches a paid one)."""
    with session() as s:
        s.execute(update(BillingOrder).where(BillingOrder.id == order_id, BillingOrder.status == "created").values(status=status, status_note=note[:240]))
        s.commit()


def _reuse_stripe(o: BillingOrder) -> dict | None:
    """The same cart's Stripe order: its session if still open. A session that
    was paid in the meantime is settled (never a second charge); otherwise None."""
    try:
        cs = stripe_provider.fetch_session(o.provider_order_id)
    except stripe_provider.ProviderError:
        return None
    if cs.get("status") == "open" and cs.get("url"):
        return _checkout_payload(o, cs["url"])
    if cs.get("status") == "complete":
        settled = _stripe_settle(o, cs)
        if settled["status"] == "paid":
            raise BillingError("ALREADY_PAID", f"Order #{o.id} for this is already paid.", 409)
    _mark(o.id, "expired", "Checkout session closed")
    return None


def _open_order(user_id: str, kind: str, lines: list[dict], plan_id: str) -> dict:
    via = provider()
    if via == "stripe":
        problem = stripe_provider.mode_problem()
        if problem:
            if stripe_provider.configured():
                log.error("Stripe checkout refused: %s", problem)  # a key is set, but in the wrong mode for APP_ENV
            raise BillingError("PAYMENTS_NOT_CONFIGURED", NOT_CONFIGURED, 503)
    elif not payments.configured():
        raise BillingError("PAYMENTS_NOT_CONFIGURED", NOT_CONFIGURED, 503)
    key = _cart_key(kind, lines)
    ids = {x.get("addon_id") or x.get("subscription_id") for x in lines}
    with session() as s:
        pending = s.exec(select(BillingOrder).where(BillingOrder.user_id == user_id, BillingOrder.status == "created")).all()
    for o in pending:
        if o.provider != via:
            _mark(o.id, "expired", "Checkout provider changed")  # can still be paid late: _fulfil accepts expired orders
            continue
        if o.cart_key == key and o.provider_order_id:
            # the same cart — reuse its order rather than open a second
            if via == "razorpay":
                return _checkout_payload(o)
            reused = _reuse_stripe(o)
            if reused:
                return reused
            continue
        if o.kind == kind and ids & {x.get("addon_id") or x.get("subscription_id") for x in o.lines}:
            raise BillingError("ORDER_PENDING", f"Order #{o.id} for some of these is still awaiting payment. Finish it, or wait {POLICY['pending_order_minutes']} minutes.", 409)
    subtotal = sum(x["amount_paise"] for x in lines)
    gst = _gst(subtotal)
    order = BillingOrder(user_id=user_id, kind=kind, lines=lines, cart_key=key, subtotal_paise=subtotal, gst_paise=gst, total_paise=subtotal + gst,
                         plan_id=plan_id, price_book_version=pb.VERSION, provider=via)
    with session() as s:
        s.add(order)
        s.commit()
        s.refresh(order)
    if via == "stripe":
        return _open_stripe(order)
    try:
        rz = payments.create_order(order.total_paise, f"aakaar-{order.id}", {"order": str(order.id), "user": user_id, "kind": kind})
    except payments.ProviderError as e:
        with session() as s:
            o = s.get(BillingOrder, order.id)
            o.status, o.status_note = "failed", str(e)[:240]
            s.add(o)
            s.commit()
        raise BillingError("PAYMENT_PROVIDER_ERROR", "The payment provider didn't accept the order. Try again in a minute.", 502) from e
    if rz.get("amount") != order.total_paise or rz.get("currency") != "INR":
        with session() as s:
            o = s.get(BillingOrder, order.id)
            o.status, o.status_note = "failed", "Provider returned a different amount"
            s.add(o)
            s.commit()
        raise BillingError("PAYMENT_PROVIDER_ERROR", "The payment provider returned a different amount.", 502)
    with session() as s:
        o = s.get(BillingOrder, order.id)
        o.provider_order_id = rz["id"]
        s.add(o)
        s.commit()
        s.refresh(o)
    return _checkout_payload(o)


def _open_stripe(order: BillingOrder) -> dict:
    """A hosted Checkout Session for an order this server priced. The amount
    comes from our row; the browser only ever receives the session's URL."""
    try:
        cs = stripe_provider.create_session(
            order_id=order.id, user_id=order.user_id, kind=order.kind, amount_minor=order.total_paise, currency=order.currency,
            description=", ".join(x["name"] for x in order.lines),
            # unique per order row, so a retry never opens a second session (and a reset dev DB never collides)
            idempotency_key=f"aakaar-order-{order.id}-{order.cart_key[-12:]}-{int(order.created_at.timestamp())}",
        )
    except stripe_provider.ProviderError as e:
        _mark(order.id, "failed", str(e))
        raise BillingError("PAYMENT_PROVIDER_ERROR", "The payment provider didn't accept the order. Try again in a minute.", 502) from e
    if cs.get("amount_total") != order.total_paise or (cs.get("currency") or "").upper() != order.currency or not cs.get("url"):
        _mark(order.id, "failed", "Provider returned a different amount")
        stripe_provider.expire_session(cs.get("id") or "")
        raise BillingError("PAYMENT_PROVIDER_ERROR", "The payment provider returned a different amount.", 502)
    with session() as s:
        o = s.get(BillingOrder, order.id)
        o.provider_order_id = cs["id"]
        s.add(o)
        s.commit()
        s.refresh(o)
    return _checkout_payload(o, cs["url"])


def create_addon_order(user_id: str, items: list[dict]) -> dict:
    lines, plan_id = _validate(user_id, items)
    return _open_order(user_id, "addons", lines, plan_id)


def create_credit_order(user_id: str, credits: int) -> dict:
    lines, plan_id = _credit_lines(user_id, credits)
    return _open_order(user_id, "credits", lines, plan_id)


def _own_sub(user_id: str, sub_id: int) -> AddonSubscription:
    with session() as s:
        sub = s.get(AddonSubscription, sub_id)
    if not sub or sub.user_id != user_id:
        raise BillingError("NOT_FOUND", "No such add-on on your account.", 404)
    return sub


def create_renewal_order(user_id: str, sub_id: int) -> dict:
    _sweep(user_id)
    sub = _own_sub(user_id, sub_id)
    a = ADDON.get(sub.addon_id)
    if sub.source != "order" or not a:
        raise BillingError("NOT_RENEWABLE", "This add-on is part of your contract.")
    if sub.status == "cancelled" or sub.cancel_at_period_end:
        raise BillingError("CANCELLED", "This add-on is set to cancel. Resume it first, then renew.", 409)
    acc = account(user_id)
    _eligible(a, acc.plan_id, user_id)
    if sub.status == "expired":
        others = [x for x in _active(user_id) if x.id != sub.id]
        clash = _conflict(others, a, sub.app_ids)
        if clash:
            raise BillingError(clash[0], clash[1], 409)
    qty = sub.pending_quantity or sub.quantity
    unit = a["price_inr"] * 100
    lines = [{"addon_id": a["id"], "subscription_id": sub.id, "name": f"{a['name']} — renewal", "quantity": qty, "unit_paise": unit,
              "amount_paise": unit * qty, "app_ids": sub.app_ids, "billing": "recurring", "unit": a["unit"]}]
    return _open_order(user_id, "renewal", lines, acc.plan_id)


# ── payment confirmation ──────────────────────────────────────────────────
def _check_payment(order: BillingOrder, payment: dict) -> str | None:
    """Why this payment can't pay this order, or None when it can."""
    if payment.get("order_id") != order.provider_order_id:
        return "payment is for a different order"
    if payment.get("currency") != "INR" or int(payment.get("amount") or 0) != order.total_paise:
        return "amount or currency doesn't match the order"
    return None


def verify(user_id: str, order_id: int, provider_order_id: str, payment_id: str, signature: str) -> dict:
    """Called by the browser after Checkout.js reports success. Trusts nothing it's sent:
    the signature is checked, then the payment is fetched from Razorpay."""
    with session() as s:
        order = s.get(BillingOrder, order_id)
    if not order or order.user_id != user_id or order.provider_order_id != provider_order_id:
        raise BillingError("NOT_FOUND", "No such order on your account.", 404)
    if order.status in ("paid", "conflict"):
        return order_dict(order)
    if not payments.configured() or not payments.verify_payment_signature(provider_order_id, payment_id, signature):
        raise BillingError("BAD_SIGNATURE", "The payment confirmation couldn't be verified.", 400)
    try:
        payment = payments.fetch_payment(payment_id)
        problem = _check_payment(order, payment)
        if problem:
            raise BillingError("PAYMENT_MISMATCH", f"Payment not accepted: {problem}.", 400)
        if payment.get("status") == "authorized":
            payment = payments.capture(payment_id, order.total_paise)
    except payments.ProviderError as e:
        raise BillingError("PAYMENT_PROVIDER_ERROR", "Couldn't confirm the payment with the provider yet. It will apply automatically once confirmed.", 502) from e
    if payment.get("status") != "captured":
        raise BillingError("PAYMENT_NOT_CAPTURED", "The payment hasn't completed. Nothing was charged to your plan.", 402)
    return _fulfil(order.id, payment_id)


def webhook(body: bytes, signature: str) -> dict:
    import json

    if not payments.verify_webhook_signature(body, signature):
        raise BillingError("BAD_SIGNATURE", "Webhook signature invalid.", 400)
    data = json.loads(body)
    event = data.get("event", "")
    payment = (((data.get("payload") or {}).get("payment") or {}).get("entity")) or {}
    with session() as s:
        order = s.exec(select(BillingOrder).where(BillingOrder.provider_order_id == payment.get("order_id"))).first() if payment.get("order_id") else None
    if not order:
        return {"ok": True, "ignored": "unknown order"}
    if event in ("payment.captured", "order.paid"):
        problem = _check_payment(order, payment)
        if problem:
            log.warning("webhook payment %s rejected for order %s: %s", payment.get("id"), order.id, problem)
            return {"ok": True, "ignored": problem}
        return {"ok": True, "order": _fulfil(order.id, payment["id"])}
    if event == "payment.failed":
        with session() as s:
            s.execute(update(BillingOrder).where(BillingOrder.id == order.id, BillingOrder.status == "created")
                   .values(status="failed", status_note=(payment.get("error_description") or "Payment failed")[:240]))
            s.commit()
    return {"ok": True}


# ── Stripe confirmation ───────────────────────────────────────────────────
def _stripe_problem(order: BillingOrder, cs: dict) -> str | None:
    """Why this Checkout Session can't pay this order, or None when it can."""
    if cs.get("id") != order.provider_order_id:
        return "session is for a different order"
    if (cs.get("metadata") or {}).get("order_id") != str(order.id) or cs.get("mode") != "payment":
        return "session details don't match the order"
    if int(cs.get("amount_total") or 0) != order.total_paise or (cs.get("currency") or "").upper() != order.currency:
        return "amount or currency doesn't match the order"
    if bool(cs.get("livemode")) != stripe_provider.live_key():
        return "test/live mode doesn't match this server"
    return None


def _stripe_settle(order: BillingOrder, cs: dict | None = None) -> dict:
    """Grant the order if Stripe says its session is paid. Always decides on
    the session as fetched from Stripe, never on what a request carried."""
    cs = cs or stripe_provider.fetch_session(order.provider_order_id)
    problem = _stripe_problem(order, cs)
    if problem:
        log.warning("stripe session %s rejected for order %s: %s", cs.get("id"), order.id, problem)
        raise BillingError("PAYMENT_MISMATCH", f"Payment not accepted: {problem}.", 400)
    if cs.get("payment_status") == "paid":
        pi = cs.get("payment_intent")
        return _fulfil(order.id, (pi if isinstance(pi, str) else (pi or {}).get("id")) or cs["id"])
    if cs.get("status") == "expired":
        _mark(order.id, "expired", "Checkout session expired")
    with session() as s:
        return order_dict(s.get(BillingOrder, order.id))


def confirm_stripe(user_id: str, session_id: str) -> dict:
    """The return page after Stripe Checkout. Speeds things up for the person
    who's there; the webhook grants the order even if they never come back."""
    with session() as s:
        order = s.exec(select(BillingOrder).where(BillingOrder.provider_order_id == session_id, BillingOrder.provider == "stripe")).first()
    if not order or order.user_id != user_id:
        raise BillingError("NOT_FOUND", "No such order on your account.", 404)
    if order.status in ("paid", "conflict"):
        return order_dict(order)
    if not stripe_provider.configured():
        raise BillingError("PAYMENTS_NOT_CONFIGURED", NOT_CONFIGURED, 503)
    try:
        return _stripe_settle(order)
    except stripe_provider.ProviderError as e:
        raise BillingError("PAYMENT_PROVIDER_ERROR", "Couldn't confirm the payment with the provider yet. It will apply automatically once confirmed.", 502) from e


STRIPE_PAID = ("checkout.session.completed", "checkout.session.async_payment_succeeded")


def stripe_webhook(body: bytes, signature: str) -> dict:
    """Stripe's events. Signature-checked over the raw body; each event id is
    handled once; an order is granted only from a freshly fetched session.
    A provider outage answers 502 so Stripe retries; anything else answers 200."""
    try:
        event = stripe_provider.parse_webhook(body, signature)
    except stripe_provider.ProviderError as e:
        raise BillingError("BAD_SIGNATURE", "Webhook signature invalid.", 400) from e
    if bool(event.get("livemode")) != stripe_provider.live_key():
        log.warning("stripe event %s ignored: livemode=%s doesn't match the configured key", event.get("id"), event.get("livemode"))
        return {"ok": True, "ignored": "mode mismatch"}
    event_id, kind = event.get("id") or "", event.get("type") or ""
    with session() as s:
        if s.exec(select(ProviderEvent).where(ProviderEvent.event_id == event_id)).first():
            return {"ok": True, "duplicate": True}
    obj = (event.get("data") or {}).get("object") or {}
    order = None
    if kind.startswith("checkout.session.") and obj.get("id"):
        with session() as s:
            order = s.exec(select(BillingOrder).where(BillingOrder.provider_order_id == obj["id"], BillingOrder.provider == "stripe")).first()
    result: dict = {"ok": True}
    if not order:
        result["ignored"] = "not an AakaarIO order"
    elif kind in STRIPE_PAID:
        try:
            result["order"] = _stripe_settle(order)
        except stripe_provider.ProviderError as e:
            raise BillingError("PAYMENT_PROVIDER_ERROR", "Stripe unreachable; retry.", 502) from e
        except BillingError as e:
            result["ignored"] = e.message  # a mismatch won't fix itself on retry — record it and stop
    elif kind == "checkout.session.async_payment_failed":
        _mark(order.id, "failed", "Payment failed")
    elif kind == "checkout.session.expired":
        _mark(order.id, "expired", "Checkout session expired")
    with session() as s:
        s.add(ProviderEvent(provider="stripe", event_id=event_id, type=kind[:80], order_id=order.id if order else None))
        try:
            s.commit()
        except IntegrityError:
            s.rollback()  # a concurrent delivery of the same event got there first; fulfilment is idempotent anyway
    return result


def _fulfil(order_id: int, payment_id: str) -> dict:
    """Mark the order paid and grant what it bought — exactly once. The status
    transition is the guard: a second verify or a webhook replay changes nothing."""
    now = _now()
    with session() as s:
        moved = s.execute(update(BillingOrder).where(BillingOrder.id == order_id, BillingOrder.status.in_(["created", "expired", "failed"]))
                       .values(status="paid", payment_id=payment_id, paid_at=now, status_note=""))
        order = s.get(BillingOrder, order_id)
        if moved.rowcount != 1:
            s.rollback()
            return order_dict(s.get(BillingOrder, order_id))
        uid = order.user_id
        if order.kind == "credits":
            n = order.lines[0]["credits"]
            s.add(CreditEvent(user_id=uid, kind="topup", credits=n, plan_id=order.plan_id, note=f"Order #{order.id} · {payment_id}"[:200]))
            _event(s, uid, "credits", order_id=order.id, credits=n, paid_inr=_rupees(order.total_paise))
        elif order.kind == "addons":
            active = list(s.exec(select(AddonSubscription).where(AddonSubscription.user_id == uid, AddonSubscription.status == "active")).all())
            clash = next((c for x in order.lines if (c := _conflict(active, ADDON[x["addon_id"]], x.get("app_ids")))), None)
            if clash:
                # paid, but something changed since checkout — never double-grant; flag for a refund
                order.status, order.status_note = "conflict", f"Paid but not applied: {clash[1]} Our team will refund or apply it."[:240]
                s.add(order)
                _event(s, uid, "conflict", order_id=order.id, reason=clash[0])
                log.error("order %s paid but conflicts: %s", order.id, clash[0])
            else:
                for x in order.lines:
                    sub = AddonSubscription(user_id=uid, addon_id=x["addon_id"], quantity=x["quantity"], app_ids=x.get("app_ids"),
                                            order_id=order.id, period_start=now, period_end=now + PERIOD)
                    s.add(sub)
                    s.flush()
                    _event(s, uid, "activate", x["addon_id"], sub.id, order.id, quantity=x["quantity"], app_ids=x.get("app_ids"), until=sub.period_end.isoformat())
        elif order.kind == "renewal":
            x = order.lines[0]
            sub = s.get(AddonSubscription, x["subscription_id"])
            start = max(now, sub.period_end) if sub.status == "active" and sub.period_end else now
            if sub.status != "active":
                sub.period_start = now
            sub.period_end = start + PERIOD
            sub.quantity, sub.pending_quantity, sub.status, sub.updated_at = x["quantity"], None, "active", now
            s.add(sub)
            _event(s, uid, "renew", sub.addon_id, sub.id, order.id, quantity=sub.quantity, until=sub.period_end.isoformat())
        s.commit()
        s.refresh(order)
        return order_dict(order)


# ── changes after purchase ────────────────────────────────────────────────
def _active_own(user_id: str, sub_id: int) -> AddonSubscription:
    _sweep(user_id)
    sub = _own_sub(user_id, sub_id)
    if sub.status != "active":
        raise BillingError("NOT_ACTIVE", "This add-on isn't active.", 409)
    if sub.source != "order":
        raise BillingError("CONTRACT", "Contract add-ons are changed through your account manager.", 403)
    return sub


def _save(sub: AddonSubscription, kind: str, **detail) -> dict:
    sub.updated_at = _now()
    with session() as s:
        s.add(sub)
        _event(s, sub.user_id, kind, sub.addon_id, sub.id, **detail)
        s.commit()
        s.refresh(sub)
    return sub_dict(sub)


def cancel(user_id: str, sub_id: int) -> dict:
    sub = _active_own(user_id, sub_id)
    if sub.cancel_at_period_end:
        return sub_dict(sub)
    sub.cancel_at_period_end = True
    return _save(sub, "cancel", effective=sub.period_end.isoformat() if sub.period_end else None)


def resume(user_id: str, sub_id: int) -> dict:
    sub = _active_own(user_id, sub_id)
    if not sub.cancel_at_period_end:
        return sub_dict(sub)
    sub.cancel_at_period_end = False
    return _save(sub, "resume")


def change_quantity(user_id: str, sub_id: int, quantity: int) -> dict:
    """Quantity changes take effect at the next renewal (POLICY['quantity_change'])."""
    sub = _active_own(user_id, sub_id)
    a = ADDON[sub.addon_id]
    if a.get("per_app"):
        raise BillingError("PER_APP", "Maintenance follows the apps it covers — add apps with a new purchase, or cancel.")
    cap = a.get("max_qty", 1)
    if cap == 1:
        raise BillingError("FIXED_QUANTITY", f"{a['name']} is a single tier, not a quantity.")
    if not 1 <= quantity <= cap:
        raise BillingError("BAD_QUANTITY", f"{a['name']}: choose between 1 and {cap}.")
    if a.get("seats"):
        acc = account(user_id)
        seat_cap = POLICY["orion_seat_cap"].get(acc.plan_id)
        others = [x for x in _active(user_id) if x.id != sub.id]
        if seat_cap and POLICY["orion_seats_included"] + _seats(others) + a["seats"] * quantity > seat_cap:
            raise BillingError("SEAT_CAP", f"That would pass the {seat_cap}-seat limit on {pb.PLANS[acc.plan_id]['name']}.", 409)
    sub.pending_quantity = None if quantity == sub.quantity else quantity
    return _save(sub, "quantity", current=sub.quantity, next=quantity)


def grant_contract(user_id: str, addon_id: str, quantity: int = 1, note: str = "") -> dict:
    """An add-on given by contract (for example ORION CRM on Max). Not reachable from the API."""
    if addon_id not in ADDON and addon_id not in CONTRACT_ONLY:
        raise BillingError("UNKNOWN_ADDON", f"There's no add-on {addon_id!r}.", 404)
    account(user_id)
    with session() as s:
        sub = AddonSubscription(user_id=user_id, addon_id=addon_id, quantity=quantity, source="contract", period_end=None)
        s.add(sub)
        s.flush()
        _event(s, user_id, "contract", addon_id, sub.id, quantity=quantity, note=note[:200])
        s.commit()
        s.refresh(sub)
    return sub_dict(sub)


# ── metered add-ons ───────────────────────────────────────────────────────
def usage(user_id: str) -> list[dict]:
    _sweep(user_id)
    meters: dict[str, dict] = {}
    for sub in _active(user_id):
        a = ADDON.get(sub.addon_id) or {}
        m = a.get("meter")
        if not m:
            continue
        e = meters.setdefault(m, {"meter": m, "allowance": 0, "since": sub.period_start, "addons": [], "overage_inr": None})
        e["allowance"] += (a.get("allowance") or a.get("runs") or 0) * sub.quantity
        e["since"] = min(e["since"], sub.period_start)
        e["addons"].append(a["name"])
        e["overage_inr"] = a.get("overage_inr") or e["overage_inr"]
    out = []
    with session() as s:
        for m, e in meters.items():
            used = int(s.exec(select(func.coalesce(func.sum(UsageEvent.quantity), 0)).where(UsageEvent.user_id == user_id, UsageEvent.meter == m, UsageEvent.at >= e["since"])).one() or 0)
            over = max(0, used - e["allowance"])
            out.append({**e, "since": e["since"].isoformat(), "used": used, "remaining": max(0, e["allowance"] - used),
                        "ratio": round(used / e["allowance"], 4) if e["allowance"] else 0,
                        "warn": e["allowance"] > 0 and used >= POLICY["notify_at"] * e["allowance"], "over": over,
                        "overage_due_inr": round(over * e["overage_inr"], 2) if e["overage_inr"] else None})
    return out


def record_meter(user_id: str, meter: str, quantity: int, ref: str = "") -> dict:
    """Count consumption of a metered add-on (called by Nova / the automation engine,
    never by the browser). Refuses past the allowance unless the add-on prices overage."""
    if quantity <= 0:
        raise BillingError("BAD_USAGE", "Usage must be positive.")
    state = next((m for m in usage(user_id) if m["meter"] == meter), None)
    if not state:
        raise BillingError("NO_ALLOWANCE", "No active add-on covers this.", 402)
    if state["used"] + quantity > state["allowance"] and not state["overage_inr"]:
        raise BillingError("QUOTA_EXCEEDED", f"This month's allowance of {state['allowance']:,} is used up. Add a pack or wait for renewal.", 402)
    with session() as s:
        s.add(UsageEvent(user_id=user_id, meter=meter, quantity=quantity, ref=ref[:64]))
        crossed = not state["warn"] and state["used"] + quantity >= POLICY["notify_at"] * state["allowance"]
        if crossed:
            _event(s, user_id, "usage_warning", meter=meter, used=state["used"] + quantity, allowance=state["allowance"])
        s.commit()
    return next(m for m in usage(user_id) if m["meter"] == meter)


# ── read models ───────────────────────────────────────────────────────────
def order_dict(o: BillingOrder) -> dict:
    return {"id": o.id, "kind": o.kind, "status": o.status, "note": o.status_note,
            "lines": [{k: v for k, v in x.items() if k not in ("unit_paise", "amount_paise")} | {"amount_inr": _rupees(x["amount_paise"])} for x in o.lines],
            "subtotal_inr": _rupees(o.subtotal_paise), "gst_inr": _rupees(o.gst_paise), "total_inr": _rupees(o.total_paise),
            "currency": o.currency, "created_at": o.created_at.isoformat(), "paid_at": o.paid_at.isoformat() if o.paid_at else None}


def sub_dict(sub: AddonSubscription, apps: dict | None = None) -> dict:
    a = ADDON.get(sub.addon_id) or {"name": CONTRACT_ONLY.get(sub.addon_id, sub.addon_id), "price_inr": 0, "unit": "contract"}
    nxt = sub.pending_quantity or sub.quantity
    return {"id": sub.id, "addon_id": sub.addon_id, "name": a["name"], "category": a.get("category"), "status": sub.status, "source": sub.source,
            "quantity": sub.quantity, "pending_quantity": sub.pending_quantity, "max_qty": a.get("max_qty", 1), "per_app": bool(a.get("per_app")),
            "apps": [{"id": x, "name": (apps or {}).get(x, x)} for x in (sub.app_ids or [])],
            "monthly_inr": a["price_inr"] * sub.quantity if sub.source == "order" else None,
            "next_monthly_inr": a["price_inr"] * nxt if sub.source == "order" and not sub.cancel_at_period_end else 0,
            "unit": a["unit"], "seats": (a.get("seats") or 0) * sub.quantity or None,
            "period_start": sub.period_start.isoformat(), "period_end": sub.period_end.isoformat() if sub.period_end else None,
            "cancel_at_period_end": sub.cancel_at_period_end}


def my_addons(user_id: str) -> dict:
    _sweep(user_id)
    with session() as s:
        subs = s.exec(select(AddonSubscription).where(AddonSubscription.user_id == user_id).order_by(AddonSubscription.id.desc()).limit(100)).all()
    apps = _apps(user_id) if any(x.app_ids for x in subs) else {}
    items = [sub_dict(x, apps) for x in subs]
    active = [x for x in items if x["status"] == "active"]
    return {"items": items, "recurring_inr": sum(x["monthly_inr"] or 0 for x in active),
            "next_renewal_inr": sum(x["next_monthly_inr"] for x in active), "gst_rate": pb.GST_RATE,
            "orion_seats": (POLICY["orion_seats_included"] + sum(x["seats"] or 0 for x in active)) if has_orion_crm(user_id) else None,
            "policy": POLICY}


def my_orders(user_id: str, limit: int = 50) -> list[dict]:
    _sweep(user_id)
    with session() as s:
        rows = s.exec(select(BillingOrder).where(BillingOrder.user_id == user_id).order_by(BillingOrder.id.desc()).limit(limit)).all()
    return [order_dict(o) for o in rows]


def my_events(user_id: str, limit: int = 100) -> list[dict]:
    with session() as s:
        rows = s.exec(select(EntitlementEvent).where(EntitlementEvent.user_id == user_id).order_by(EntitlementEvent.id.desc()).limit(limit)).all()
    return [{"kind": e.kind, "addon_id": e.addon_id, "name": (ADDON.get(e.addon_id) or {}).get("name") or CONTRACT_ONLY.get(e.addon_id or "", None),
             "subscription_id": e.subscription_id, "order_id": e.order_id, "detail": e.detail, "at": e.at.isoformat()} for e in rows]


def status(user_id: str) -> dict:
    """What the add-ons page needs to know about this user, in one call."""
    acc = account(user_id)
    _sweep(user_id)
    active = _active(user_id)
    plan = pb.PLANS[acc.plan_id]
    return {
        "plan": acc.plan_id, "plan_name": plan["name"], "orion_crm": has_orion_crm(user_id, acc.plan_id),
        "active": [{"addon_id": x.addon_id, "quantity": x.quantity, "app_ids": x.app_ids or []} for x in active],
        "apps": [{"id": k, "name": v} for k, v in _apps(user_id).items()],
        "payments": payments_on(),
        "provider": provider(),
        "topup": {"rate_inr": plan.get("topup_inr") if plan["status"] == "published" else None,
                  "proposed_rate_inr": plan.get("topup_inr") if plan["status"] == "proposed" else None, **pb.CREDIT_TOPUP},
    }
