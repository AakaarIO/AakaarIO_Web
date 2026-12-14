"""Price engine: every displayed and invoiced amount comes from here.

Annual billing = the documented 20% discount. Rounding is defined once:
  INR  monthly equivalent rounded DOWN to the whole rupee (₹1,999 → ₹1,599)
  USD  monthly equivalent rounded to the cent ($24.99 → $19.99)
The annual invoice is that monthly equivalent × 12, so card, comparison and
invoice can never disagree. USD prices are the documented international list
prices — never an FX conversion of INR (the architecture adds a premium).
"""

from __future__ import annotations

import math
from decimal import ROUND_HALF_UP, Decimal

from . import payments
from . import pricebook as pb


class PricingError(ValueError):
    pass


def monthly_equivalent(amount: float, currency: str, interval: str) -> float:
    if currency not in pb.CURRENCIES or interval not in pb.INTERVALS:
        raise PricingError(f"unsupported {currency}/{interval}")
    if interval == "month" or amount == 0:
        return float(amount)
    discounted = Decimal(str(amount)) * (1 - Decimal(str(pb.ANNUAL_DISCOUNT)))
    if currency == "INR":
        return float(math.floor(discounted))
    return float(discounted.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def quote(plan_id: str, currency: str, interval: str) -> dict:
    """What a plan costs for a currency and billing interval."""
    plan = pb.PLANS.get(plan_id)
    if not plan:
        raise PricingError(f"unknown plan {plan_id}")
    list_price = plan["price"][currency]
    per_month = monthly_equivalent(list_price, currency, interval)
    billed = per_month * 12 if interval == "year" else per_month
    return {
        "plan": plan_id,
        "currency": currency,
        "interval": interval,
        "list_monthly": list_price,
        "per_month": per_month,
        "billed_amount": round(billed, 2),
        "billed_every": "year" if interval == "year" else "month",
        "saving_per_year": round((list_price - per_month) * 12, 2) if interval == "year" else 0,
        "from": bool(plan.get("from")),
        "quote_only": bool(plan.get("quote")),
        "free": bool(plan.get("free")),
        "tax_note": "+18% GST" if currency == "INR" else "Taxes as applicable",
    }


def book(currency: str = "INR", interval: str = "month") -> dict:
    """The public price book, with prices resolved for currency × interval."""
    if currency not in pb.CURRENCIES or interval not in pb.INTERVALS:
        raise PricingError("currency must be INR or USD and interval month or year")
    plans = []
    payments_on = payments.mode_problem() is None
    for pid in pb.PLAN_ORDER:
        p = pb.PLANS[pid]
        co = p["checkout"]
        online = (payments_on and co["available"] and not p.get("free")
                  and currency in co.get("currencies", []) and interval in co.get("intervals", []))
        plans.append({"id": pid, **{k: v for k, v in p.items() if k != "price"}, "list_price": p["price"], "quote": quote(pid, currency, interval),
                      "buy_online": online})
    return {
        "version": pb.VERSION,
        "effective_from": pb.EFFECTIVE_FROM,
        "currency": currency,
        "interval": interval,
        "annual_discount": pb.ANNUAL_DISCOUNT,
        "gst_rate": pb.GST_RATE,
        "plan_order": pb.PLAN_ORDER,
        "self_serve": pb.SELF_SERVE,
        "plans": plans,
        "categories": [{"id": c, "label": label} for c, label in pb.CATEGORIES],
        "features": pb.FEATURES,
        "addons": pb.ADDONS,
        "addon_categories": [{"id": c, "label": label} for c, label in pb.ADDON_CATEGORIES],
        "addon_policy": pb.ADDON_POLICY,
        "credit_topup": {**pb.CREDIT_TOPUP, "rates": [{"plan": pid, "name": p["name"], "rate_inr": p.get("topup_inr"), "status": p["status"]} for pid, p in pb.PLANS.items()]},
        "data_belt": pb.DATA_BELT_CONFIGS,
        "data_belt_drivers": pb.DATA_BELT_DRIVERS,
        "orion": pb.ORION,
        "credit_tasks": pb.CREDIT_TASKS,
        "policies": pb.POLICIES,
        "developer_comparison": pb.DEVELOPER_COMPARISON,
    }


def validate() -> list[str]:
    """Consistency problems in the price book (empty = consistent)."""
    problems = []
    if list(pb.PLANS) != pb.PLAN_ORDER:
        problems.append("PLANS and PLAN_ORDER disagree")
    for pid, p in pb.PLANS.items():
        for cur in pb.CURRENCIES:
            if cur not in p["price"]:
                problems.append(f"{pid}: no {cur} price")
        if not 3 <= len(p["highlights"]) <= 5:
            problems.append(f"{pid}: needs 3–5 highlights")
        if p["status"] not in ("published", "proposed"):
            problems.append(f"{pid}: bad status")
    seen = set()
    for f in pb.FEATURES:
        if f["id"] in seen:
            problems.append(f"duplicate feature {f['id']}")
        seen.add(f["id"])
        missing = set(pb.PLAN_ORDER) - set(f["values"])
        if missing:
            problems.append(f"{f['id']}: missing {sorted(missing)}")
        for pid, v in f["values"].items():
            if v["state"] == "limited" and not v["note"]:
                problems.append(f"{f['id']}/{pid}: 'limited' must say what the limit is")
    cats = {c for c, _ in pb.ADDON_CATEGORIES}
    ids = [a["id"] for a in pb.ADDONS]
    if len(ids) != len(set(ids)):
        problems.append("duplicate add-on id")
    for a in pb.ADDONS:
        for pid in a.get("eligible", []) + a.get("included_in", []):
            if pid not in pb.PLANS:
                problems.append(f"add-on {a['id']}: unknown plan {pid}")
        if set(a.get("eligible", [])) & set(a.get("included_in", [])):
            problems.append(f"add-on {a['id']}: a plan can't both include it and buy it")
        if a.get("category") not in cats:
            problems.append(f"add-on {a['id']}: unknown category")
        if a.get("billing") not in ("recurring", "quote"):
            problems.append(f"add-on {a['id']}: billing must be recurring or quote")
        if not (isinstance(a.get("price_inr"), int) and a["price_inr"] > 0):
            problems.append(f"add-on {a['id']}: needs a whole-rupee price")
        if a.get("per_app") and not a.get("tier_group"):
            problems.append(f"add-on {a['id']}: per-app add-ons need a tier group")
        if a.get("tier_group") and a.get("max_qty", 1) != 1:
            problems.append(f"add-on {a['id']}: a tier is bought once, not in quantity")
        if "unlimited" in (a.get("quota") or "").lower() and "fair use" not in a["quota"].lower():
            problems.append(f"add-on {a['id']}: 'unlimited' must state its fair-use limit")
    if {o["id"] for o in pb.ORION["standalone"]} != set(pb.ORION_PLANS):
        problems.append("ORION offers and ORION_PLANS disagree")
    # top-ups must not undercut a plan's own per-credit rate
    for pid, p in pb.PLANS.items():
        if p.get("topup_inr") and p["credits"]["amount"]:
            rate = p["price"]["INR"] / p["credits"]["amount"]
            if p["topup_inr"] < rate:
                problems.append(f"{pid}: top-up ₹{p['topup_inr']} undercuts the plan rate ₹{rate:.2f}")
    return problems
