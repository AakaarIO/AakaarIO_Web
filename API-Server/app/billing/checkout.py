"""Add-on and credit checkout.

The flow:
  1. cart → `preview()`        validated and priced on the server
  2.      → `create_*_order()` a billing_orders row plus a Razorpay order
     (add-ons, renewals, extra credits, a month of an AakaarIO plan, a month or year of ORION)
  3. browser pays (Checkout.js) → `verify()`, or Razorpay's webhook → `webhook()`
  4. both end in `_fulfil()`, which moves the order to `paid` once, and only
     after the payment's signature, status, amount and currency are checked.
     Only then are subscriptions activated or credits granted.
     Both paths re-fetch the payment from Razorpay; neither trusts what it was sent.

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
import json
import logging
import os
from datetime import timedelta

from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlmodel import func, select

from . import payments
from . import pricebook as pb
from .models import AddonSubscription, BillingAccount, BillingOrder, CreditEvent, EntitlementEvent, PlanTerm, ProviderEvent, UsageEvent, _now
from .service import BillingError, account, lock_user, session
from app.ace import wallet as ace_wallet

log = logging.getLogger("aakaario.billing")

ADDON = {a["id"]: a for a in pb.ADDONS}
POLICY = pb.ADDON_POLICY
PERIOD = timedelta(days=POLICY["period_days"])
CONTRACT_ONLY = {"orion_crm": "ORION CRM"}  # granted by contract, never sold on this page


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


# ORION only knows its own plans: Enterprise and Ecosystem include ORION at Pro
# level; any other account with ORION CRM (Max + the contract add-on) is Basic.
ORION_PLAN_FOR = {"enterprise": "orion_pro", "ecosystem": "orion_pro"}


def orion_plan(plan_id: str) -> str:
    """The ORION plan an AakaarIO plan maps to. What an account really has is orion_level()."""
    return ORION_PLAN_FOR.get(plan_id, "orion_basic")


ORION_RANK = {None: 0, "orion_basic": 1, "orion_pro": 2}


def _orion_name(level: str) -> str:
    return pb.ORION_PLANS[level]["name"]


def _orion_level(sub: AddonSubscription) -> str:
    return pb.ORION_SUBS[sub.addon_id][0]


def _orion_sub(active: list[AddonSubscription]) -> AddonSubscription | None:
    """The ORION plan this account bought on its own, if it has one."""
    own = [x for x in active if x.addon_id in pb.ORION_SUBS]
    return max(own, key=lambda x: ORION_RANK[_orion_level(x)]) if own else None


def _orion_included(active: list[AddonSubscription], plan_id: str) -> str | None:
    """The ORION plan this account has without buying one: from its AakaarIO plan or a contract."""
    crm = next(f for f in pb.FEATURES if f["id"] == "crm")["values"][plan_id]["state"]
    return orion_plan(plan_id) if crm == "included" or any(x.addon_id == "orion_crm" for x in active) else None


def _self_serve(plan_id: str) -> bool:
    """Plans a user can move between on their own: the self-serve tiers and anything sold online (Max)."""
    return plan_id in pb.SELF_SERVE or bool(pb.PLANS[plan_id]["checkout"]["available"])


def has_orion_crm(user_id: str, plan_id: str | None = None) -> bool:
    return orion_access(user_id, plan_id)["level"] is not None


def orion_access(user_id: str, plan_id: str | None = None) -> dict:
    """What this account may use in ORION, and why: the better of what its AakaarIO
    plan (or contract) includes and the ORION plan it bought on its own.

    `until` is set only when nothing but the bought plan gives access, so when that
    ends ORION closes. An account whose AakaarIO plan includes ORION stays open and
    goes back to the included level at its next sign-in."""
    plan_id = plan_id or account(user_id).plan_id
    active = [x for x in _active(user_id) if x.period_end is None or x.period_end > _now()]
    included, own = _orion_included(active, plan_id), _orion_sub(active)
    bought = _orion_level(own) if own else None
    level = max(included, bought, key=ORION_RANK.get)
    alone = included is None and own is not None
    y = pb.ORION_PLANS.get(level)
    return {"level": level, "included": included, "bought": bought, "standalone": alone,
            "until": own.period_end if alone else None,
            # a plan bought on its own holds its included people plus any seat packs
            "max_users": min(y["max_users"], y["users"] + _seats(active)) if alone else None,
            # Nova questions a month from add-ons, on top of the plan's own
            "nova_extra": sum((ADDON[x.addon_id].get("allowance") or 0) * x.quantity for x in active
                              if ADDON.get(x.addon_id, {}).get("meter") == "nova_queries"),
            "runs_extra": sum((ADDON[x.addon_id].get("runs") or 0) * x.quantity for x in active
                              if ADDON.get(x.addon_id, {}).get("meter") == "automation_runs")}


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
    # A workspace with ORION CRM may also buy ORION add-ons by its ORION plan (ORION
    # pricing sheet). That only adds to what the AakaarIO plan allows, never removes.
    op = (orion_access(user_id, plan_id)["level"] or orion_plan(plan_id)) if a.get("orion") and has_orion_crm(user_id, plan_id) else None
    orion_name = "ORION Pro" if op == "orion_pro" else "ORION Basic"
    if op and op in a.get("orion_included", []):
        raise BillingError("ALREADY_INCLUDED", f"{a['name']} is already included in {orion_name}.")
    if plan_id not in a.get("eligible", []) and not (op and op in a["orion"]):
        if op:
            need = " or ".join("ORION Pro" if x == "orion_pro" else "ORION Basic" for x in a["orion"])
            raise BillingError("NOT_ELIGIBLE", f"{a['name']} is for {need} — your workspace is on {orion_name}.", 403)
        raise BillingError("NOT_ELIGIBLE", f"{a['name']} is available on {_plan_names(a['eligible'])} — you're on {pb.PLANS[plan_id]['name']}.", 403)
    if a.get("requires") == "ORION CRM" and not has_orion_crm(user_id, plan_id):
        raise BillingError("REQUIRES_ORION", f"{a['name']} works on ORION CRM data. Get ORION Basic or Pro, or an AakaarIO plan that includes it.", 403)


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
    included, cap, owner = _seat_rules(user_id, acc.plan_id)
    if added and cap and included + _seats(active) + added > cap:
        raise BillingError("SEAT_CAP", f"{owner} supports up to {cap} ORION seats. Above that is {'ORION Pro' if owner == 'ORION Basic' else 'Enterprise — talk to our team'}.", 409)
    return lines, acc.plan_id


def _seat_rules(user_id: str, plan_id: str) -> tuple[int, int | None, str]:
    """(seats included, most seats allowed, the plan that sets them)."""
    acc = orion_access(user_id, plan_id)
    if acc["standalone"]:
        y = pb.ORION_PLANS[acc["level"]]
        return y["users"], y["max_users"], y["name"]
    return POLICY["orion_seats_included"], POLICY["orion_seat_cap"].get(plan_id), pb.PLANS[plan_id]["name"]


def _totals(lines: list[dict]) -> tuple[int, int, int]:
    """(subtotal, GST, total) in paise. Most prices are before GST; a line marked
    `gst_included` (ORION on its own) is what the customer pays, so GST is taken out of it."""
    amount = sum(x["amount_paise"] for x in lines)
    if all(x.get("gst_included") for x in lines):
        rate = 100 + round(pb.GST_RATE * 100)
        net = (amount * 100 + rate // 2) // rate
        return net, amount - net, amount
    gst = _gst(amount)
    return amount, gst, amount + gst


def _summary(lines: list[dict], plan_id: str) -> dict:
    subtotal, gst, total = _totals(lines)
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
        "total_inr": _rupees(total),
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


# ── plans bought online: a month of Starter, Pro or Max ───────────────────
RENEW_WINDOW = timedelta(days=7)  # a plan can be renewed from a week before it ends


def _price_inr(plan_id: str) -> int:
    return pb.PLANS[plan_id]["price"]["INR"]


def _current_term(user_id: str) -> PlanTerm | None:
    with session() as s:
        return s.exec(select(PlanTerm).where(PlanTerm.user_id == user_id, PlanTerm.status == "active")
                      .order_by(PlanTerm.period_end.desc())).first()


def _plan_lines(user_id: str, plan_id: str, interval: str) -> tuple[list[dict], str]:
    p = pb.PLANS.get(plan_id)
    if not p:
        raise BillingError("UNKNOWN_PLAN", "That plan doesn't exist.", 404)
    co = p["checkout"]
    if not co["available"] or p.get("free") or interval not in co.get("intervals", []):
        raise BillingError("NOT_SOLD_ONLINE", co.get("reason") or f"{p['name']} isn't sold online — request access instead.", 403)
    acc = account(user_id)
    cur = pb.PLANS[acc.plan_id]["name"]
    if acc.status in ("read_only", "suspended"):
        raise BillingError("ACCOUNT_RESTRICTED", "Your account is restricted — contact support to change plans.", 403)
    if not _self_serve(acc.plan_id):
        raise BillingError("CONTRACT_PLAN", f"You're on {cur} under a contract — your account manager changes it.", 409)
    if acc.plan_id != plan_id and _price_inr(acc.plan_id) > _price_inr(plan_id):
        raise BillingError("PLAN_DOWNGRADE", f"You're on {cur}. Moving down to {p['name']} isn't self-serve yet — let {cur} end, or contact us.", 409)
    renew = acc.plan_id == plan_id
    term = _current_term(user_id)
    if renew and term and term.plan_id == plan_id and term.period_end - _now() > RENEW_WINDOW:
        raise BillingError("RENEW_EARLY", f"{p['name']} is paid until {term.period_end:%d %b %Y}. You can renew from a week before.", 409)
    unit = _price_inr(plan_id) * 100
    return [{"plan_id": plan_id, "name": f"{p['name']} plan — {'renewal, ' if renew else ''}1 month", "quantity": 1, "unit_paise": unit,
             "amount_paise": unit, "interval": interval, "billing": "recurring", "unit": "per month", "credits": p["credits"]["amount"]}], acc.plan_id


def plan_preview(user_id: str, plan_id: str, interval: str = "month") -> dict:
    lines, current = _plan_lines(user_id, plan_id, interval)
    return {**_summary(lines, current), "period_days": pb.PLAN_TERM_DAYS}


def create_plan_order(user_id: str, plan_id: str, interval: str = "month") -> dict:
    lines, current = _plan_lines(user_id, plan_id, interval)
    return _open_order(user_id, "plan", lines, current)


# ── ORION on its own: Basic or Pro for a whole company, by the month or year ─
# Held as an AddonSubscription (pb.ORION_SUBS names them) whose period is the paid
# term, so it expires, shows in billing and is audited like everything else.
# It never touches the AakaarIO plan or its credits.


def _term(interval: str) -> timedelta:
    return timedelta(days=pb.ORION_TERMS[interval]["days"])


def _renew_from(sub: AddonSubscription):
    return sub.period_end - timedelta(days=pb.ORION_TERMS[pb.ORION_SUBS[sub.addon_id][1]]["renew_days"])


def _orion_lines(user_id: str, level: str, interval: str) -> tuple[list[dict], str]:
    sku = next((k for k, v in pb.ORION_SUBS.items() if v == (level, interval)), None)
    if not sku:
        raise BillingError("UNKNOWN_PLAN", "That ORION plan doesn't exist.", 404)
    y = pb.ORION_PLANS[level]
    acc = account(user_id)
    if acc.status in ("read_only", "suspended"):
        raise BillingError("ACCOUNT_RESTRICTED", "Your account is restricted — contact support to change plans.", 403)
    _sweep(user_id)
    active = _active(user_id)
    included, own = _orion_included(active, acc.plan_id), _orion_sub(active)
    if ORION_RANK[included] >= ORION_RANK[level]:
        raise BillingError("ALREADY_INCLUDED", f"Your {pb.PLANS[acc.plan_id]['name']} account already includes {_orion_name(included)}.", 409)
    if own and own.source != "order":
        raise BillingError("CONTRACT_PLAN", "Your ORION plan is part of a contract — your account manager changes it.", 409)
    price, credit, mode = y["price_inr"][interval], 0, "new"
    if own:
        had, had_per = pb.ORION_SUBS[own.addon_id]
        until = f"{_orion_name(had)} is paid until {own.period_end:%d %b %Y}."
        if own.addon_id == sku:
            mode = "renewal"
            if _now() < _renew_from(own):
                raise BillingError("RENEW_EARLY", f"{until} You can renew from {_renew_from(own):%d %b %Y}.", 409)
        elif ORION_RANK[had] > ORION_RANK[level]:
            raise BillingError("PLAN_DOWNGRADE", f"{until} You can choose {y['name']} when it ends.", 409)
        elif had_per == "year" and interval == "month":
            # a paid year is worth more than a month, so it can't be turned into one
            raise BillingError("YEAR_RUNNING", f"{until} You can pay by the month when it ends" + (f", or upgrade to {y['name']} by the year now." if had != level else "."), 409)
        else:
            # up a plan, or from monthly to yearly: the days not used yet come off the
            # price, and the new term starts today
            mode = "upgrade" if had != level else "switch"
            days = max(0, (own.period_end - _now()).days)
            credit = min(price - 1, pb.ORION_PLANS[had]["price_inr"][had_per] * days // pb.ORION_TERMS[had_per]["days"])
    paise = (price - credit) * 100
    what = {"new": "", "renewal": ", renewal", "upgrade": ", upgrade", "switch": ", from monthly to yearly"}[mode]
    return [{"addon_id": sku, "name": f"{y['name']} — 1 {interval}{what}", "quantity": 1, "unit_paise": paise, "amount_paise": paise, "gst_included": True,
             "billing": "recurring", "unit": f"per {interval}", "interval": interval, "mode": mode, "list_inr": price, "credit_inr": credit,
             "subscription_id": own.id if own else None, "was_until": own.period_end.isoformat() if own else None}], acc.plan_id


def create_orion_order(user_id: str, level: str, interval: str) -> dict:
    lines, plan_id = _orion_lines(user_id, level, interval)
    return _open_order(user_id, "orion", lines, plan_id)


def orion_offers(user_id: str) -> dict:
    """Everything the ORION plan page shows: what the account has, and for each plan
    and term either its price today or the reason it can't be bought now."""
    acc = account(user_id)
    _sweep(user_id)
    access = orion_access(user_id, acc.plan_id)
    own = _orion_sub(_active(user_id))
    offers = []
    for level, y in pb.ORION_PLANS.items():
        terms = {}
        for interval, term in pb.ORION_TERMS.items():
            t = {"price_inr": y["price_inr"][interval], "quote": None, "blocked": None}
            try:
                lines, plan_id = _orion_lines(user_id, level, interval)
                t["quote"] = {**_summary(lines, plan_id), "period_days": term["days"]}
            except BillingError as e:
                t["blocked"] = {"code": e.code, "message": e.message}
            terms[interval] = t
        offers.append({"id": level, "name": y["name"], "users": y["users"], "max_users": y["max_users"], "terms": terms})
    return {"aakaario_plan": acc.plan_id, "aakaario_plan_name": pb.PLANS[acc.plan_id]["name"], "level": access["level"], "included": access["included"],
            "standalone": access["standalone"], "payments": payments_on(), "offers": offers,
            "bought": {"id": _orion_level(own), "name": _orion_name(_orion_level(own)), "interval": pb.ORION_SUBS[own.addon_id][1],
                       "until": own.period_end.isoformat() if own.period_end else None} if own else None}


def orion_ended(user_id: str) -> dict | None:
    """The last ORION plan of its own that ran out, so ORION's door can say "renew" rather than "buy"."""
    with session() as s:
        sub = s.exec(select(AddonSubscription).where(AddonSubscription.user_id == user_id, AddonSubscription.addon_id.in_(list(pb.ORION_SUBS)),
                                                     AddonSubscription.status != "upgraded", AddonSubscription.period_end < _now())
                     .order_by(AddonSubscription.period_end.desc())).first()
    return {"id": _orion_level(sub), "name": _orion_name(_orion_level(sub)), "ended": sub.period_end.isoformat()} if sub else None


def _fulfil_orion(s, order: BillingOrder, now) -> None:
    """Start, extend or upgrade the ORION plan that was paid for."""
    x, uid = order.lines[0], order.user_id
    level, interval = pb.ORION_SUBS[x["addon_id"]]
    lock_user(s, uid)   # two orders paid at once must not both start a plan
    acc = s.get(BillingAccount, uid)
    active = [a for a in s.exec(select(AddonSubscription).where(AddonSubscription.user_id == uid, AddonSubscription.status == "active")).all()
              if a.period_end is None or a.period_end > now]
    own = _orion_sub(active)
    same = own is not None and own.id == x["subscription_id"] and own.period_end and own.period_end.isoformat() == x["was_until"]
    if ORION_RANK[_orion_included(active, acc.plan_id)] >= ORION_RANK[level] or (own and not same):
        # paid, but the account changed since checkout — never charge twice quietly; flag for a refund
        order.status, order.status_note = "conflict", "Paid but not applied: your ORION plan changed since checkout. Our team will refund or apply it."
        s.add(order)
        _event(s, uid, "conflict", x["addon_id"], order_id=order.id, reason="ORION_PLAN_CHANGED")
        log.error("order %s paid but the ORION plan changed", order.id)
        return
    if own and x["mode"] == "renewal":
        own.period_end, own.cancel_at_period_end, own.updated_at = own.period_end + _term(interval), False, now
        s.add(own)
        _event(s, uid, "renew", own.addon_id, own.id, order.id, until=own.period_end.isoformat())
        return
    if own:
        own.status, own.period_end, own.updated_at = "upgraded", now, now
        s.add(own)
        _event(s, uid, "upgrade", own.addon_id, own.id, order.id, to=x["addon_id"], credit_inr=x["credit_inr"])
    sub = AddonSubscription(user_id=uid, addon_id=x["addon_id"], order_id=order.id, period_start=now, period_end=now + _term(interval))
    s.add(sub)
    s.flush()
    _event(s, uid, "activate", x["addon_id"], sub.id, order.id, until=sub.period_end.isoformat())


# ── orders ────────────────────────────────────────────────────────────────
def _cart_key(kind: str, lines: list[dict]) -> str:
    parts = sorted(f"{x.get('addon_id') or x.get('plan_id') or 'credits'}*{x['quantity']}@{','.join(sorted(x.get('app_ids') or []))}#{x.get('subscription_id') or ''}" for x in lines)
    return kind + ":" + hashlib.sha256("|".join(parts).encode()).hexdigest()[:40]


def _checkout_payload(o: BillingOrder) -> dict:
    return {**order_dict(o), "key_id": payments.key_id(), "provider_order_id": o.provider_order_id,
            "amount_paise": o.total_paise, "description": ", ".join(x["name"] for x in o.lines)[:250]}


def _await_provider_order(order_id: int, wait_s: float = 8.0) -> dict | None:
    """Another request for the same cart is opening its provider order — wait for it."""
    import time

    end = time.monotonic() + wait_s
    while time.monotonic() < end:
        with session() as s:
            o = s.get(BillingOrder, order_id)
        if o.provider_order_id and o.status == "created":
            return _checkout_payload(o)
        if o.status != "created":
            return None
        time.sleep(0.05)
    return None


NOT_CONFIGURED = ("PAYMENTS_NOT_CONFIGURED", "Online payment isn't switched on yet. Send this as a purchase request and our team will set it up.", 503)


def payments_on() -> bool:
    return payments.mode_problem() is None


def _open_order(user_id: str, kind: str, lines: list[dict], plan_id: str) -> dict:
    """One pending order per cart, however many times Pay is pressed: the pending-
    order check and the insert run under the user's lock, so concurrent clicks
    (tabs, devices, retries) all get the same order. The provider call happens
    after the lock is released."""
    if not payments.configured():
        raise BillingError(*NOT_CONFIGURED)
    problem = payments.mode_problem()
    if problem:
        log.error("checkout refused: %s", problem)  # the reason stays in the logs, never in the response
        raise BillingError(*NOT_CONFIGURED)
    key = _cart_key(kind, lines)
    ids = {x.get("addon_id") or x.get("subscription_id") for x in lines}
    subtotal, gst, total = _totals(lines)
    order = BillingOrder(user_id=user_id, kind=kind, lines=lines, cart_key=key, subtotal_paise=subtotal, gst_paise=gst, total_paise=total,
                         plan_id=plan_id, price_book_version=pb.VERSION)
    same = None
    with session() as s:
        lock_user(s, user_id)
        pending = s.exec(select(BillingOrder).where(BillingOrder.user_id == user_id, BillingOrder.status == "created")).all()
        for o in pending:
            if o.cart_key == key:
                same = o.id  # the same cart — reuse its order rather than open a second
                break
            if o.kind == kind and ids & {x.get("addon_id") or x.get("subscription_id") for x in o.lines}:
                s.rollback()
                raise BillingError("ORDER_PENDING", f"Order #{o.id} for some of these is still awaiting payment. Finish it, or wait {POLICY['pending_order_minutes']} minutes.", 409)
        if same is None:
            s.add(order)
            s.commit()
            s.refresh(order)
        else:
            s.rollback()
    if same is not None:
        payload = _await_provider_order(same)
        if payload:
            return payload
        raise BillingError("ORDER_PENDING", "This order is still being prepared — try again in a moment.", 409)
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


def create_addon_order(user_id: str, items: list[dict]) -> dict:
    lines, plan_id = _validate(user_id, items)
    return _open_order(user_id, "addons", lines, plan_id)


def topups_enabled() -> bool:
    """Buying top-ups stays off until the commercial top-up pricing is approved
    (ACE brief §4): set TOPUP_CHECKOUT_ENABLED=true to sell them."""
    return (os.getenv("TOPUP_CHECKOUT_ENABLED") or "").strip().lower() in ("1", "true", "yes")


def create_credit_order(user_id: str, credits: int) -> dict:
    if not topups_enabled():
        raise BillingError("TOPUP_DISABLED", "Extra credits aren't on sale yet — they open once top-up pricing is approved.", 403)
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
    if sub.addon_id in pb.ORION_SUBS:
        return create_orion_order(user_id, *pb.ORION_SUBS[sub.addon_id])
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


RECONCILE_WINDOW = timedelta(days=3)


def reconcile(user_id: str) -> list[dict]:
    """Settle this user's open orders straight from Razorpay. Covers the case where
    the money was taken but neither /checkout/verify (Checkout closed or crashed
    after paying) nor the webhook (unreachable, e.g. on localhost) told us. The
    payment is Razorpay's own record and passes the same checks as verify."""
    if not payments.configured():
        return []
    with session() as s:
        pending = s.exec(select(BillingOrder).where(
            BillingOrder.user_id == user_id, BillingOrder.status == "created",
            BillingOrder.provider_order_id.is_not(None), BillingOrder.created_at >= _now() - RECONCILE_WINDOW)).all()
    settled = []
    for order in pending:
        try:
            for payment in payments.fetch_order_payments(order.provider_order_id):
                if payment.get("status") not in ("authorized", "captured") or _check_payment(order, payment):
                    continue
                if payment["status"] == "authorized":
                    payment = payments.capture(payment["id"], order.total_paise)
                if payment.get("status") == "captured":
                    settled.append(_fulfil(order.id, payment["id"]))
                    break
        except payments.ProviderError as e:
            log.warning("reconcile order %s: provider unavailable (%s)", order.id, e)
    return settled


def _seen(event_id: str) -> bool:
    if not event_id:
        return False
    with session() as s:
        return s.exec(select(ProviderEvent).where(ProviderEvent.event_id == event_id)).first() is not None


def _record(event_id: str, kind: str, order_id: int | None) -> None:
    if not event_id:
        return
    with session() as s:
        s.add(ProviderEvent(provider="razorpay", event_id=event_id[:255], type=kind[:64], order_id=order_id))
        try:
            s.commit()
        except IntegrityError:
            s.rollback()  # a concurrent delivery of the same event got there first


def webhook(body: bytes, signature: str, event_id: str = "") -> dict:
    """Razorpay's server-to-server callback. Delivery is at-least-once and may be out
    of order: the signature is checked over the raw body, the event id de-duplicates,
    and the payment is re-fetched from Razorpay before anything is granted. Any
    non-2xx makes Razorpay retry (for 24 h), so a provider hiccup returns 502."""
    if not payments.verify_webhook_signature(body, signature):
        raise BillingError("BAD_SIGNATURE", "Webhook signature invalid.", 400)
    try:
        data = json.loads(body)
        if not isinstance(data, dict):
            raise ValueError("not an object")
    except ValueError as e:
        raise BillingError("BAD_PAYLOAD", "Webhook body isn't a JSON object.", 400) from e
    if _seen(event_id):
        return {"ok": True, "duplicate": True}
    event = str(data.get("event") or "")
    sent = (((data.get("payload") or {}).get("payment") or {}).get("entity")) or {}
    with session() as s:
        order = s.exec(select(BillingOrder).where(BillingOrder.provider_order_id == sent.get("order_id"))).first() if sent.get("order_id") else None
    if not order:
        _record(event_id, event, None)
        return {"ok": True, "ignored": "unknown order"}
    out: dict = {"ok": True}
    if event in ("payment.authorized", "payment.captured", "order.paid"):
        try:
            payment = payments.fetch_payment(str(sent.get("id") or ""))  # Razorpay's word, not the body's
            problem = _check_payment(order, payment)
            if not problem and payment.get("status") == "authorized":
                payment = payments.capture(payment["id"], order.total_paise)
        except payments.ProviderError as e:
            log.warning("webhook %s for order %s: provider unavailable (%s)", event, order.id, e)
            raise BillingError("PAYMENT_PROVIDER_ERROR", "Provider unavailable; retry later.", 502) from e
        if problem:
            log.warning("webhook payment %s rejected for order %s: %s", payment.get("id"), order.id, problem)
            out["ignored"] = problem
        elif payment.get("status") == "captured":
            out["order"] = _fulfil(order.id, payment["id"])
        else:
            out["ignored"] = f"payment is {payment.get('status')}"
    elif event == "payment.failed":
        with session() as s:
            s.execute(update(BillingOrder).where(BillingOrder.id == order.id, BillingOrder.status == "created")
                   .values(status="failed", status_note=(sent.get("error_description") or "Payment failed")[:240]))
            s.commit()
    _record(event_id, event, order.id)
    return out


def _fulfil(order_id: int, payment_id: str) -> dict:
    """Mark the order paid and grant what it bought — exactly once. The status
    transition is the guard: a second verify or a webhook replay changes nothing.
    Credits go through ACE (app/ace/wallet.py), keyed on the order, inside this
    same transaction."""
    now = _now()
    with session() as s0:
        o = s0.get(BillingOrder, order_id)
    if o is not None:
        ace_wallet.ensure_wallet(o.user_id)   # never create a wallet inside the order transaction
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
            ace_wallet.grant(s, uid, n, idempotency_key=f"order:{order.id}:credits", source="topup", reference_id=payment_id,
                             note=f"Order #{order.id} · {payment_id}", plan_id=order.plan_id)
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
        elif order.kind == "plan":
            _fulfil_plan(s, order, now)
        elif order.kind == "orion":
            _fulfil_orion(s, order, now)
        s.commit()
        s.refresh(order)
        return order_dict(order)


def _fulfil_plan(s, order: BillingOrder, now) -> None:
    """Switch the account to the plan it paid for, add a term and the month's credits.
    A renewal of the same plan starts where the current term ends."""
    x, uid = order.lines[0], order.user_id
    acc = s.get(BillingAccount, uid)
    if not _self_serve(acc.plan_id) or (acc.plan_id != x["plan_id"] and _price_inr(acc.plan_id) > _price_inr(x["plan_id"])):
        # paid, but the plan changed since checkout — never silently downgrade; flag for a refund
        order.status, order.status_note = "conflict", "Paid but not applied: your plan changed since checkout. Our team will refund or apply it."
        s.add(order)
        _event(s, uid, "conflict", order_id=order.id, reason="PLAN_CHANGED")
        log.error("order %s paid but the plan changed: %s → %s", order.id, acc.plan_id, x["plan_id"])
        return
    terms = s.exec(select(PlanTerm).where(PlanTerm.user_id == uid, PlanTerm.status == "active")).all()
    same = [t.period_end for t in terms if t.plan_id == x["plan_id"] and t.period_end > now]
    start = max(same) if same else now
    for t in terms:
        if t.plan_id != x["plan_id"]:
            t.status = "superseded"
            s.add(t)
    term = PlanTerm(user_id=uid, plan_id=x["plan_id"], interval=x.get("interval", "month"), order_id=order.id,
                    period_start=start, period_end=start + timedelta(days=pb.PLAN_TERM_DAYS))
    s.add(term)
    previous = acc.plan_id
    acc.plan_id, acc.status, acc.price_book_version, acc.updated_at = x["plan_id"], "active", order.price_book_version, now
    s.add(acc)
    n = pb.PLANS[x["plan_id"]]["credits"]["amount"]
    ace_wallet.grant(s, uid, n, idempotency_key=f"order:{order.id}:plan", source="plan", reference_id=order.payment_id,
                     note=f"{pb.PLANS[x['plan_id']]['name']}: monthly credits · order #{order.id}", plan_id=x["plan_id"])
    _event(s, uid, "plan", order_id=order.id, plan=x["plan_id"], previous=previous, credits=n, until=term.period_end.isoformat())
    from app.services import events

    events.subscription_changed(s, uid, plan_id=x["plan_id"], mrr_inr=_price_inr(x["plan_id"]), until=term.period_end.isoformat())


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
    if sub.addon_id in pb.ORION_SUBS:
        raise BillingError("FIXED_QUANTITY", "An ORION plan covers your whole company — add people with Workforce seat packs.")
    a = ADDON[sub.addon_id]
    if a.get("per_app"):
        raise BillingError("PER_APP", "Maintenance follows the apps it covers — add apps with a new purchase, or cancel.")
    cap = a.get("max_qty", 1)
    if cap == 1:
        raise BillingError("FIXED_QUANTITY", f"{a['name']} is a single tier, not a quantity.")
    if not 1 <= quantity <= cap:
        raise BillingError("BAD_QUANTITY", f"{a['name']}: choose between 1 and {cap}.")
    if a.get("seats"):
        included, seat_cap, owner = _seat_rules(user_id, account(user_id).plan_id)
        others = [x for x in _active(user_id) if x.id != sub.id]
        if seat_cap and included + _seats(others) + a["seats"] * quantity > seat_cap:
            raise BillingError("SEAT_CAP", f"That would pass the {seat_cap}-seat limit on {owner}.", 409)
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
def _term_dict(t: PlanTerm | None) -> dict | None:
    if not t:
        return None
    return {"plan": t.plan_id, "interval": t.interval, "from": t.period_start.isoformat(), "until": t.period_end.isoformat(),
            "renewable": t.period_end - _now() <= RENEW_WINDOW, "grace_days": pb.PLAN_GRACE_DAYS}


def order_dict(o: BillingOrder) -> dict:
    return {"id": o.id, "kind": o.kind, "status": o.status, "note": o.status_note,
            "lines": [{k: v for k, v in x.items() if k not in ("unit_paise", "amount_paise")} | {"amount_inr": _rupees(x["amount_paise"])} for x in o.lines],
            "subtotal_inr": _rupees(o.subtotal_paise), "gst_inr": _rupees(o.gst_paise), "total_inr": _rupees(o.total_paise),
            "currency": o.currency, "created_at": o.created_at.isoformat(), "paid_at": o.paid_at.isoformat() if o.paid_at else None}


def sub_dict(sub: AddonSubscription, apps: dict | None = None) -> dict:
    level, per = pb.ORION_SUBS.get(sub.addon_id, (None, None))
    a = ADDON.get(sub.addon_id) or {"name": _orion_name(level) if level else CONTRACT_ONLY.get(sub.addon_id, sub.addon_id), "price_inr": 0,
                                    "unit": f"per {per}" if level else "contract"}
    nxt = sub.pending_quantity or sub.quantity
    return {"id": sub.id, "addon_id": sub.addon_id, "name": a["name"], "category": a.get("category"), "status": sub.status, "source": sub.source,
            "quantity": sub.quantity, "pending_quantity": sub.pending_quantity, "max_qty": a.get("max_qty", 1), "per_app": bool(a.get("per_app")),
            "apps": [{"id": x, "name": (apps or {}).get(x, x)} for x in (sub.app_ids or [])],
            "monthly_inr": a["price_inr"] * sub.quantity if sub.source == "order" else None,
            "next_monthly_inr": a["price_inr"] * nxt if sub.source == "order" and not sub.cancel_at_period_end else 0,
            # ORION bought on its own: its price (GST included) for one `interval`; not part of the monthly add-on totals
            "orion_inr": pb.ORION_PLANS[level]["price_inr"][per] if level and sub.source == "order" else None, "interval": per,
            "renewable": sub.status == "active" and sub.period_end is not None and _now() >= _renew_from(sub) if level else None,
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
            "orion_seats": (_seat_rules(user_id, account(user_id).plan_id)[0] + sum(x["seats"] or 0 for x in active)) if has_orion_crm(user_id) else None,
            "policy": POLICY}


def my_orders(user_id: str, limit: int = 50) -> list[dict]:
    _sweep(user_id)
    with session() as s:
        rows = s.exec(select(BillingOrder).where(BillingOrder.user_id == user_id).order_by(BillingOrder.id.desc()).limit(limit)).all()
    return [order_dict(o) for o in rows]


def my_events(user_id: str, limit: int = 100) -> list[dict]:
    with session() as s:
        rows = s.exec(select(EntitlementEvent).where(EntitlementEvent.user_id == user_id).order_by(EntitlementEvent.id.desc()).limit(limit)).all()
    return [{"kind": e.kind, "addon_id": e.addon_id, "name": (ADDON.get(e.addon_id) or pb.ORION_PLANS.get(pb.ORION_SUBS.get(e.addon_id, ("",))[0]) or {}).get("name") or CONTRACT_ONLY.get(e.addon_id or "", None),
             "subscription_id": e.subscription_id, "order_id": e.order_id, "detail": e.detail, "at": e.at.isoformat()} for e in rows]


def status(user_id: str) -> dict:
    """What the add-ons page needs to know about this user, in one call."""
    acc = account(user_id)
    _sweep(user_id)
    active = _active(user_id)
    plan = pb.PLANS[acc.plan_id]
    return {
        "plan": acc.plan_id, "plan_name": plan["name"], "orion_crm": has_orion_crm(user_id, acc.plan_id),
        "orion_plan": orion_access(user_id, acc.plan_id)["level"] or orion_plan(acc.plan_id),
        "active": [{"addon_id": x.addon_id, "quantity": x.quantity, "app_ids": x.app_ids or []} for x in active],
        "apps": [{"id": k, "name": v} for k, v in _apps(user_id).items()],
        "payments": payments_on(),
        "account_status": acc.status,
        "plan_term": _term_dict(_current_term(user_id)),
        "topup": {"rate_inr": plan.get("topup_inr") if plan["status"] == "published" else None,
                  "proposed_rate_inr": plan.get("topup_inr") if plan["status"] == "proposed" else None, **pb.CREDIT_TOPUP},
    }
