"""Unit economics for self-serve plans — the pricing workbook's model, in code.

Source: Doc/Aakaario_Pricing_Architecture.xlsx — sheets 'Inputs', 'LLM Cost
Model', 'Unit Economics' and 'Break-even' (figures checked 19 Sep 2026). The
formulas below are the workbook's own (Unit Economics rows 24–39), so the
existing plans reproduce the workbook's results; tests/test_billing.py checks
that. Builder is then evaluated with the SAME model — nothing about it is
assumed profitable.

All money is ₹ per customer per month, ex-GST.
"""

from __future__ import annotations

from dataclasses import dataclass, field, asdict

# ── Inputs (sheet 'Inputs') ─────────────────────────────────────────────────
FX = 96.0                      # USD → INR planning rate
PAY_FEE_IN = 0.035             # Razorpay subscription, India
UNIT_COST_USD = 3.5            # per 250m-CPU unit / month ($30 node, 30% RI, 6 units)
DB_PER_APP_USD = 2.24          # shared Postgres, schema-per-tenant
STORAGE_USD_PER_GB = 0.125
SANDBOX_INR = 10.0             # per 72-hour preview generation

# ₹ per credit, by task archetype and routing profile (sheet 'LLM Cost Model' §2)
COST_PER_CREDIT = {
    #            small     normal    large     complex
    "baseline": (1.463040, 1.336320, 1.349486, 1.464686),
    "routed": (1.345997, 1.229414, 1.241527, 1.347531),
    "lean": (1.024128, 0.935424, 0.944640, 1.025280),
}

# Fixed burn and the documented customer mix (sheet 'Break-even')
FIXED_BURN = 764_500.0
MARGIN_GUARDRAIL = 0.10        # alert when a self-serve plan's trailing 30-day margin < 10%


@dataclass
class PlanInputs:
    price: float                       # ₹/month ex-GST
    credits: int                       # included credits / month
    routing: str                       # baseline | routed | lean
    mix: tuple                         # share of credits: small, normal, large, complex
    utilisation: float                 # expected credits used ÷ granted
    live_apps: int
    compute_units: int                 # 250m-CPU units per app
    scale_to_zero: float               # 1 = always on
    shared_db: int                     # 1 = generated backend with a shared-DB schema
    storage_gb: float
    overhead_usd: float                # per-app ingress/logs/backups
    sandboxes: int                     # preview generations / month
    support: float                     # ₹ support allocation
    misc: float                        # ₹ monitoring, email, Sentry
    topup: float                       # ₹ per extra credit


@dataclass
class PlanEconomics:
    inputs: dict
    llm_cost_per_credit: float
    revenue_per_credit: float
    llm_full: float
    llm_expected: float
    infra_per_app: float
    infra_total: float
    payment_fees: float
    support_misc: float
    cogs_full: float
    cogs_expected: float
    margin_full: float
    margin_expected: float
    break_even_utilisation: float
    verdict: str
    checks: list = field(default_factory=list)

    def to_dict(self) -> dict:
        return asdict(self)


def evaluate(p: PlanInputs) -> PlanEconomics:
    """The workbook's Unit Economics block, row for row."""
    rates = COST_PER_CREDIT[p.routing]
    llm_cpc = sum(share * rate for share, rate in zip(p.mix, rates))
    llm_full = p.credits * llm_cpc
    llm_exp = llm_full * p.utilisation
    infra_app = (p.compute_units * p.scale_to_zero * UNIT_COST_USD + p.shared_db * DB_PER_APP_USD
                 + p.storage_gb * STORAGE_USD_PER_GB + p.overhead_usd) * FX
    infra = p.live_apps * infra_app + p.sandboxes * SANDBOX_INR
    fees = p.price * PAY_FEE_IN
    sup = p.support + p.misc
    cogs_full = llm_full + infra + fees + sup
    cogs_exp = llm_exp + infra + fees + sup
    m_full = (p.price - cogs_full) / p.price
    m_exp = (p.price - cogs_exp) / p.price
    be = 0.0 if llm_full == 0 else (p.price - infra - fees - sup) / llm_full
    verdict = "LOSS at full burn" if m_full < 0 else ("THIN (<10% at full burn)" if m_full < 0.10 else "OK")
    return PlanEconomics(asdict(p), llm_cpc, p.price / p.credits, llm_full, llm_exp, infra_app, infra, fees, sup,
                         cogs_full, cogs_exp, m_full, m_exp, be, verdict)


# ── The documented plans (sheet 'Unit Economics', recommended columns) ─────
DOCUMENTED = {
    "starter": PlanInputs(1999, 1500, "lean", (0.30, 0.55, 0.15, 0.0), 0.55, 1, 1, 0.5, 0, 1, 0.75, 6, 150, 60, 3.50),
    "pro": PlanInputs(15000, 6000, "routed", (0.10, 0.35, 0.30, 0.25), 0.65, 3, 2, 1, 1, 5, 1.5, 25, 700, 300, 3.25),
    "max": PlanInputs(24999, 10000, "routed", (0.08, 0.30, 0.30, 0.32), 0.70, 4, 3, 1, 1, 10, 1.5, 40, 1600, 500, 3.00),
}

# ── Builder — PROPOSED inputs, to be approved before checkout ──────────────
# Positioned between Starter and Pro: Frontend + Blueprint, limited Backend and
# Boss orchestration, one basic always-on deployment with a shared-DB schema.
# Routed models (backend work), a mix between Starter's and Pro's, and the
# same support/misc step-up as the price. Every value here is an assumption.
BUILDER_PROPOSED = PlanInputs(
    price=7499, credits=2500, routing="routed",
    mix=(0.20, 0.45, 0.25, 0.10), utilisation=0.60,
    live_apps=1, compute_units=2, scale_to_zero=1, shared_db=1, storage_gb=3, overhead_usd=1.5,
    sandboxes=12, support=400, misc=150, topup=3.40,
)

# Contribution of the enterprise plans at base (sheet 'Break-even' §B, from 'Enterprise Build').
ENTERPRISE_CONTRIBUTION = {"enterprise": (50000, 21590.0), "ecosystem": (120000, 35600.0)}


def builder_review(inputs: PlanInputs = BUILDER_PROPOSED) -> dict:
    """Builder against the workbook's guardrails. Returns the numbers and every
    check, so the result can be published as 'pending approval' — not asserted."""
    b = evaluate(inputs)
    pro = evaluate(DOCUMENTED["pro"])
    starter = evaluate(DOCUMENTED["starter"])
    plan_rate = inputs.price / inputs.credits
    checks = [
        ("Profitable at expected use (target 25–35%)", b.margin_expected >= 0.25, f"{b.margin_expected:.1%}"),
        ("Not loss-making at 100% credit burn (floor 10%)", b.margin_full >= MARGIN_GUARDRAIL, f"{b.margin_full:.1%}"),
        ("Top-ups can't undercut the plan's own credit rate", inputs.topup >= plan_rate, f"₹{inputs.topup:.2f} ≥ ₹{plan_rate:.2f}/credit"),
        # Higher plans buy credits cheaper (Pro ₹2.50, Max ₹2.50); Starter is the
        # exception — lean models make its credits cheapest to serve and to buy.
        ("Per-credit price at or above Pro's (volume discount points upward)", plan_rate >= pro.revenue_per_credit,
         f"Builder ₹{plan_rate:.2f} vs Pro ₹{pro.revenue_per_credit:.2f} (Starter ₹{starter.revenue_per_credit:.2f})"),
        ("Pro stays the better deal at Pro's credit volume",
         inputs.price + max(0, DOCUMENTED["pro"].credits - inputs.credits) * inputs.topup > DOCUMENTED["pro"].price,
         f"Builder topped up to {DOCUMENTED['pro'].credits:,} credits = ₹{inputs.price + (DOCUMENTED['pro'].credits - inputs.credits) * inputs.topup:,.0f} vs Pro ₹{DOCUMENTED['pro'].price:,}"),
        ("Builder top-up isn't cheaper than Pro's", inputs.topup >= DOCUMENTED["pro"].topup, f"₹{inputs.topup:.2f} vs Pro ₹{DOCUMENTED['pro'].topup:.2f}"),
    ]
    b.checks = [{"check": c, "pass": bool(ok), "detail": d} for c, ok, d in checks]
    return b.to_dict()


def break_even(mix: dict) -> dict:
    """Break-even paying customers for a plan mix ({plan: share}) at expected use."""
    contribution = {}
    for plan, share in mix.items():
        if plan in ENTERPRISE_CONTRIBUTION:
            price, contrib = ENTERPRISE_CONTRIBUTION[plan]
        else:
            inputs = BUILDER_PROPOSED if plan == "builder" else DOCUMENTED[plan]
            e = evaluate(inputs)
            price, contrib = inputs.price, inputs.price - e.cogs_expected
        contribution[plan] = (share, price, contrib)
    arpu = sum(s * p for s, p, _ in contribution.values())
    contrib = sum(s * c for s, _, c in contribution.values())
    customers = FIXED_BURN / contrib
    return {"mix": mix, "arpu": arpu, "contribution": contrib, "break_even_customers": customers, "mrr_at_break_even": customers * arpu}


# The workbook's mix, and an ILLUSTRATIVE mix with Builder taking a share of
# Starter and Pro customers. The real mix must come from the funnel.
MIX_DOCUMENTED = {"starter": 0.58, "pro": 0.30, "max": 0.08, "enterprise": 0.035, "ecosystem": 0.005}
MIX_WITH_BUILDER = {"starter": 0.50, "builder": 0.13, "pro": 0.25, "max": 0.08, "enterprise": 0.035, "ecosystem": 0.005}
