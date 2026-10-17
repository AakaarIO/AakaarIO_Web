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
    for pid in pb.PLAN_ORDER:
        p = pb.PLANS[pid]
        plans.append({"id": pid, **{k: v for k, v in p.items() if k != "price"}, "list_price": p["price"], "quote": quote(pid, currency, interval)})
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
        "data_belt": pb.DATA_BELT_CONFIGS,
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
    for a in pb.ADDONS:
        for pid in a.get("eligible", []) + a.get("included_in", []):
            if pid not in pb.PLANS:
                problems.append(f"add-on {a['id']}: unknown plan {pid}")
    # top-ups must not undercut a plan's own per-credit rate
    for pid, p in pb.PLANS.items():
        if p.get("topup_inr") and p["credits"]["amount"]:
            rate = p["price"]["INR"] / p["credits"]["amount"]
            if p["topup_inr"] < rate:
                problems.append(f"{pid}: top-up ₹{p['topup_inr']} undercuts the plan rate ₹{rate:.2f}")
    return problems
