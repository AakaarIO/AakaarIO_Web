"""The AakaarIO price book — plans, prices, credits, entitlements, add-ons,
ORION and Data Belt, as data. Versioned; every screen reads it from here.

Source of truth: Doc/Aakaario_Pricing_Architecture.(docx|xlsx) and
Doc/ORION_Pricing_Architecture.xlsx (figures checked 19 Sep 2026).

Builder is the one plan that is NOT in the documents: its price, credits and
entitlements are PROPOSED (see economics.BUILDER_PROPOSED and
docs/PRICING.md). It is published with status "proposed" and no checkout.

Feature states: included · limited · manual · addon · optional · custom · none
"""

from __future__ import annotations

VERSION = "2026-10-17.1"
EFFECTIVE_FROM = "2026-10-17"
SOURCES = ["Aakaario_Pricing_Architecture.docx", "Aakaario_Pricing_Architecture.xlsx", "ORION_Pricing_Architecture.xlsx"]
ANNUAL_DISCOUNT = 0.20
GST_RATE = 0.18
CURRENCIES = ("INR", "USD")
INTERVALS = ("month", "year")

PLAN_ORDER = ["start", "starter", "builder", "pro", "max", "enterprise", "ecosystem"]
SELF_SERVE = ["start", "starter", "builder", "pro"]

# Online checkout isn't integrated yet (no payment provider in the codebase).
# Paid plans therefore route to a stored request; flip `available` per plan
# once a provider and price ids exist — the page follows automatically.
_NO_CHECKOUT = {"available": False, "provider": None, "price_ids": {"INR": {"month": None, "year": None}, "USD": {"month": None, "year": None}},
                "reason": "Online checkout isn't live yet — request access and we'll set your plan up."}

PLANS = {
    "start": {
        "name": "Start", "status": "published", "group": "self_serve",
        "audience": "Anyone evaluating AakaarIO", "tagline": "Try the builder, free.",
        "price": {"INR": 0, "USD": 0}, "from": False, "free": True,
        "credits": {"amount": 500, "period": "one-time", "note": "One-time trial credits"},
        "rollover": "none", "topup_inr": None, "live_apps": 0,
        "highlights": ["Frontend and Blueprint agents", "Basic project workspace", "Basic AI interaction", "Basic project preview"],
        "restrictions": ["No backend generation", "No deployment"],
        "support": "Community and docs",
        "cta": {"label": "Get Started Free", "action": "signup"},
        "checkout": {**_NO_CHECKOUT, "available": True, "reason": None},
    },
    "starter": {
        "name": "Starter", "status": "published", "group": "self_serve",
        "audience": "Individual builders, students, freelancers and small projects", "tagline": "Design and ship small sites.",
        "price": {"INR": 1999, "USD": 24.99}, "from": False,
        "credits": {"amount": 1500, "period": "month", "note": "Resets monthly"},
        "rollover": "none", "topup_inr": 3.50, "live_apps": 1,
        "highlights": ["Frontend and Blueprint generation", "UI modification", "Project workspace", "Basic deployment — 1 app, static/edge"],
        "restrictions": ["Backend, database and connectors are manual (you build them)", "aakaario.app subdomain — no custom domain", "No Git integration (manual export)"],
        "support": "Email (best effort)",
        "cta": {"label": "Choose Starter", "action": "request_access"},
        "checkout": _NO_CHECKOUT,
    },
    "builder": {
        "name": "Builder", "status": "proposed", "group": "self_serve",
        "audience": "Builders who need more than interfaces, before the full production workflow", "tagline": "Build more than interfaces.",
        "price": {"INR": 7499, "USD": 99}, "from": False,
        "credits": {"amount": 2500, "period": "month", "note": "Resets monthly"},
        "rollover": "none", "topup_inr": 3.40, "live_apps": 1,
        "highlights": ["Frontend and Blueprint agents", "Backend Agent for basic APIs and data models (limited)", "Boss Agent orchestration for supported tasks (limited)", "1 basic deployment"],
        "restrictions": ["No Maintenance L1, custom domain, Git or priority support — those are Pro", "Backend generation and integrations are limited"],
        "support": "Email (best effort)",
        "cta": {"label": "Join the Builder waitlist", "action": "waitlist"},
        "checkout": {**_NO_CHECKOUT, "reason": "Builder is in pricing review — join the waitlist and we'll tell you when it opens."},
        "proposal_note": "Proposed plan: price, credits and limits are pending approval and may change before launch.",
    },
    "pro": {
        "name": "Pro", "status": "published", "group": "self_serve", "badge": "Most popular",
        "audience": "Founders, agencies and small teams shipping production software", "tagline": "Full AI software development.",
        "price": {"INR": 15000, "USD": 199}, "from": False,
        "credits": {"amount": 6000, "period": "month", "note": "Up to 20% rolls over for one month"},
        "rollover": "20% cap, one month", "topup_inr": 3.25, "live_apps": 3,
        "highlights": ["Blueprint, Frontend, Backend and Boss agents", "Database, API and auth generation", "AI code modification and debugging", "Deployment engine — 3–4 deployments/month", "Maintenance L1, SEO L1, custom domain and Git"],
        "restrictions": ["ORION and Data Belt are not included", "Advanced integrations are limited"],
        "support": "Priority support",
        "cta": {"label": "Get Pro", "action": "request_access"},
        "checkout": _NO_CHECKOUT,
    },
    "max": {
        "name": "Max", "status": "published", "group": "advanced",
        "audience": "Advanced AakaarIO users and growing businesses", "tagline": "Advanced AakaarIO.",
        "price": {"INR": 24999, "USD": 339}, "from": True,
        "credits": {"amount": 10000, "period": "month", "from": True, "note": "Up to 20% rolls over for one month"},
        "rollover": "20% cap, one month", "topup_inr": 3.00, "live_apps": 4,
        "highlights": ["Everything in Pro, with higher AI usage", "Advanced deployment and higher limits", "Advanced AI debugging", "Maintenance L2 and SEO L2", "Advanced integrations and automation"],
        "restrictions": ["ORION is an eligible add-on, not included", "Data Belt is an add-on (from ₹25,000/month)"],
        "support": "Priority support",
        "cta": {"label": "Explore Max", "action": "request_access"},
        "checkout": _NO_CHECKOUT,
    },
    "enterprise": {
        "name": "Enterprise", "status": "published", "group": "business",
        "audience": "Companies running software and customer operations on one platform", "tagline": "AakaarIO + ORION.",
        "price": {"INR": 50000, "USD": 2499}, "from": True, "quote": True,
        "credits": {"amount": 8000, "period": "month", "from": True, "note": "8,000 base, configurable"},
        "rollover": "contract", "topup_inr": None, "live_apps": None,
        "highlights": ["The full AakaarIO platform with all core agents", "ORION: CRM, Nova AI, Workforce, Intelligence and Automation", "Google Workspace, Microsoft 365, Slack, Jira, Notion, Git and MCP connectors", "Production monitoring", "Priority enterprise support and SLA options"],
        "restrictions": ["Data Belt is optional (from ₹25,000/month)", "Shared multi-tenant infrastructure with isolation; dedicated capacity is an upgrade"],
        "support": "Priority enterprise support, shared CSM",
        "cta": {"label": "Talk to Sales", "action": "sales"},
        "checkout": {**_NO_CHECKOUT, "reason": "Enterprise is quoted — talk to our team."},
    },
    "ecosystem": {
        "name": "Ecosystem", "status": "published", "group": "business",
        "audience": "Organisations that need the complete software, business and data ecosystem", "tagline": "The complete AakaarIO ecosystem.",
        "price": {"INR": 120000, "USD": 4249}, "from": True, "quote": True,
        "credits": {"amount": 12000, "period": "month", "from": True, "note": "12,000 base, configurable"},
        "rollover": "contract", "topup_inr": None, "live_apps": None,
        "highlights": ["Everything in Enterprise", "ORION Max/Extreme and Nova AI Max", "The full Data Belt", "The full connector ecosystem", "Dedicated infrastructure and a dedicated support engineer"],
        "restrictions": ["Custom pricing above ₹1,20,000/month — it stays within Ecosystem"],
        "support": "Dedicated support engineer",
        "cta": {"label": "Request a Quote", "action": "sales"},
        "checkout": {**_NO_CHECKOUT, "reason": "Ecosystem is quoted — request a quote."},
    },
}


def _row(rid, label, category, values, tip=None):
    """values: plan → (state, note) — note says what a limit actually is."""
    return {"id": rid, "label": label, "category": category, "tip": tip,
            "values": {p: {"state": v[0], "note": v[1] if len(v) > 1 else None} for p, v in values.items()}}


I, L, M, A, O, C, N = "included", "limited", "manual", "addon", "optional", "custom", "none"
P = " (proposed)"
CATEGORIES = [("build", "Build"), ("deploy", "Deploy"), ("maintain", "Maintain"), ("orion", "ORION"), ("data", "Data"), ("support", "Support & administration")]

FEATURES = [
    # ── Build
    _row("frontend", "Frontend Agent", "build", {"start": (I, "Within the 500 one-time credits"), "starter": (I,), "builder": (I,), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    _row("blueprint", "Blueprint Agent", "build", {"start": (I,), "starter": (I,), "builder": (I,), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    _row("backend", "Backend Agent", "build", {"start": (N,), "starter": (M, "You build the backend yourself"), "builder": (L, "Basic APIs and data models" + P), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    _row("boss", "Boss Agent", "build", {"start": (N,), "starter": (N,), "builder": (L, "Orchestration for supported tasks" + P), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)},
         tip="Quality gate plus workload and credit estimation before a task runs."),
    _row("database", "Database generation", "build", {"start": (N,), "starter": (M,), "builder": (L, "Basic data models" + P), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    _row("api", "API generation", "build", {"start": (N,), "starter": (M,), "builder": (L, "Basic APIs" + P), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    _row("auth", "Authentication generation", "build", {"start": (N,), "starter": (M,), "builder": (N, "Pro and above" + P), "pro": (I, "JWT + RBAC"), "max": (I, "JWT + RBAC"), "enterprise": (I,), "ecosystem": (I,)}),
    _row("modify", "AI code modification", "build", {"start": (L, "Frontend/UI changes only"), "starter": (L, "Frontend/UI changes only"), "builder": (L, "Frontend and basic backend" + P), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    _row("debug", "AI debugging", "build", {"start": (N,), "starter": (N,), "builder": (N, "Pro and above" + P), "pro": (I,), "max": (I, "Advanced debugging"), "enterprise": (I,), "ecosystem": (I,)}),
    # ── Deploy
    _row("preview", "Project preview", "deploy", {"start": (L, "Basic preview"), "starter": (I,), "builder": (L, "Limited preview and test environments" + P), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    _row("deploy", "Deployment engine", "deploy", {"start": (N,), "starter": (L, "Basic: static/edge"), "builder": (L, "1 basic deployment" + P), "pro": (I, "3–4 deployments/month"), "max": (I, "Higher limits"), "enterprise": (I, "Advanced"), "ecosystem": (I, "Advanced")}),
    _row("live_apps", "Live apps", "deploy", {"start": (N,), "starter": (L, "1 app"), "builder": (L, "1 app" + P), "pro": (L, "3 apps"), "max": (L, "4 apps"), "enterprise": (C,), "ecosystem": (C,)}),
    _row("domain", "Custom domain", "deploy", {"start": (N,), "starter": (N, "aakaario.app subdomain"), "builder": (N, "aakaario.app subdomain"), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    _row("git", "Git integration", "deploy", {"start": (N,), "starter": (M, "Manual export"), "builder": (M, "Manual export"), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    _row("adv_deploy", "Advanced deployment", "deploy", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (N,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    # ── Maintain
    _row("maint", "Maintenance", "maintain", {"start": (N,), "starter": (A, "L1 ₹500 or L2 ₹1,500 per app"), "builder": (A, "L1 or L2 per app" + P), "pro": (I, "L1"), "max": (I, "L2"), "enterprise": (C, "L3, human-led"), "ecosystem": (C, "L3, human-led")},
         tip="L1: weekly dependency scan, uptime probe, automated patch PRs. L2: daily scanning, auto-fix PRs, performance tuning, a 30-minute monthly human review. L3: human-led with SLA and incident response."),
    _row("seo", "SEO optimisation", "maintain", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (I, "L1"), "max": (I, "L2"), "enterprise": (I, "Advanced"), "ecosystem": (I, "Advanced")}),
    _row("monitoring", "Production monitoring", "maintain", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (L, "Uptime probe via Maintenance L1"), "max": (L, "Daily scans via Maintenance L2"), "enterprise": (I,), "ecosystem": (I,)}),
    _row("integrations", "Advanced integrations", "maintain", {"start": (N,), "starter": (N,), "builder": (L, "Limited backend integrations" + P), "pro": (L, "Business connectors as add-ons"), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    # ── ORION
    _row("crm", "ORION CRM", "orion", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (N,), "max": (A, "Eligible add-on, not default"), "enterprise": (I, "Full CRM"), "ecosystem": (I, "ORION Max/Extreme")}),
    _row("nova", "Nova AI", "orion", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (N,), "max": (A, "With ORION CRM"), "enterprise": (I, "Nova AI Pro-level"), "ecosystem": (I, "Nova AI Max")},
         tip="AI search and business intelligence over ORION data. Quotas: Pro 1,000 queries/month, Max 2,000 (₹1.50/query over)."),
    _row("workforce", "Workforce", "orion", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (N,), "max": (A, "With ORION CRM"), "enterprise": (I, "10 seats free, packs beyond"), "ecosystem": (I, "Advanced")}),
    _row("intelligence", "Intelligence", "orion", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (N,), "max": (A, "With ORION CRM"), "enterprise": (I, "Pro (Max optional)"), "ecosystem": (I, "Advanced")}),
    _row("automation", "Automation", "orion", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (N,), "max": (A, "₹1,499 per 10,000 runs, with ORION CRM"), "enterprise": (I,), "ecosystem": (I, "Advanced")}),
    _row("connectors", "Business connectors", "orion", {"start": (N,), "starter": (M,), "builder": (M,), "pro": (A, "From ₹499 per connector"), "max": (A, "From ₹499 per connector"), "enterprise": (I, "Google, Microsoft 365, Slack, Jira, Notion, Git, MCP"), "ecosystem": (I, "Full connector ecosystem")},
         tip="Google restricted scopes need Google's security review (CASA) before they can be enabled."),
    # ── Data
    _row("data_belt", "Data Belt", "data", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (N,), "max": (A, "From ₹25,000/month"), "enterprise": (O, "From ₹25,000/month"), "ecosystem": (I, "Full Data Belt")},
         tip="Ingestion, ETL/ELT, transformation, data quality, schema management, CDC, streaming, lakehouse, warehouse and semantic layer."),
    _row("data_volume", "Data-volume limits", "data", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (N,), "max": (L, "Core: ≤200 GB, ≤6 connectors, daily batch"), "enterprise": (C, "Scoped per configuration"), "ecosystem": (C, "Scoped per configuration")}),
    _row("cdc_stream", "CDC and streaming", "data", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (N,), "max": (A, "Adds a worker node"), "enterprise": (O,), "ecosystem": (I,)}),
    _row("storage_opt", "Storage optimisation", "data", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (A, "₹599 / ₹999 / ₹1,799"), "max": (A, "₹599 / ₹999 / ₹1,799"), "enterprise": (O,), "ecosystem": (I,)}),
    _row("dedicated", "Dedicated infrastructure", "data", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (N,), "max": (N,), "enterprise": (O, "Shared with isolation by default; dedicated is an upgrade"), "ecosystem": (I,)}),
    # ── Support & administration
    _row("support", "Support channel", "support", {"start": (L, "Community and docs"), "starter": (L, "Email, best effort"), "builder": (L, "Email, best effort" + P), "pro": (I, "Priority"), "max": (I, "Priority"), "enterprise": (I, "Priority enterprise, shared CSM"), "ecosystem": (I, "Dedicated support engineer")}),
    _row("response", "Response-time commitment", "support", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (N,), "max": (N,), "enterprise": (C, "By contract"), "ecosystem": (C, "By contract")},
         tip="Self-serve plans have no published response-time commitment."),
    _row("sla", "SLA", "support", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (N,), "max": (L, "Best-effort 99.5% target"), "enterprise": (I, "99.9% target"), "ecosystem": (I, "99.95% target, dedicated escalation")},
         tip="Uptime targets, not guarantees on self-serve. Contractual SLA terms are agreed per Enterprise/Ecosystem contract."),
    _row("architecture", "Custom architecture", "support", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (N,), "max": (N,), "enterprise": (C, "Scoped"), "ecosystem": (C, "Scoped")}),
]

ADDONS = [
    {"id": "maint_l1", "group": "Maintenance", "name": "Maintenance L1", "price_inr": 500, "unit": "per app / month", "eligible": ["starter", "builder"], "included_in": ["pro"],
     "detail": "Weekly dependency scan, uptime probe, automated patch PRs.", "quota": None},
    {"id": "maint_l2", "group": "Maintenance", "name": "Maintenance L2", "price_inr": 1500, "unit": "per app / month", "eligible": ["starter", "builder", "pro"], "included_in": ["max"],
     "detail": "Daily scanning, auto-fix PRs, performance tuning, a 30-minute monthly human review.", "quota": None},
    {"id": "nova_pro", "group": "ORION", "name": "Nova AI Pro", "price_inr": 1000, "unit": "per month", "eligible": ["max"], "included_in": ["enterprise"], "requires": "ORION CRM",
     "detail": "AI search and business intelligence over ORION data.", "quota": "1,000 queries / month"},
    {"id": "nova_max", "group": "ORION", "name": "Nova AI Max", "price_inr": 2500, "unit": "per month", "eligible": ["max", "enterprise"], "included_in": ["ecosystem"], "requires": "ORION CRM",
     "detail": "Context-aware analytics, deeper automation, cross-source understanding.", "quota": "2,000 queries / month · ₹1.50 per query over"},
    {"id": "wf_10", "group": "ORION", "name": "Workforce +10 seats", "price_inr": 1000, "unit": "per month", "eligible": ["max", "enterprise"], "requires": "ORION CRM", "detail": "Seats beyond the included 10.", "quota": "+10 seats"},
    {"id": "wf_25", "group": "ORION", "name": "Workforce +25 seats", "price_inr": 2000, "unit": "per month", "eligible": ["max", "enterprise"], "requires": "ORION CRM", "detail": "Seats beyond the included 10.", "quota": "+25 seats"},
    {"id": "wf_50", "group": "ORION", "name": "Workforce +50 seats", "price_inr": 3000, "unit": "per month", "eligible": ["max", "enterprise"], "requires": "ORION CRM", "detail": "Seats beyond the included 10.", "quota": "+50 seats"},
    {"id": "intel_pro", "group": "ORION", "name": "Intelligence Pro", "price_inr": 599, "unit": "per month", "eligible": ["max"], "included_in": ["enterprise"], "requires": "ORION CRM", "detail": "Dashboards and reports.", "quota": "10–15 reports / dashboards"},
    {"id": "intel_max", "group": "ORION", "name": "Intelligence Max", "price_inr": 999, "unit": "per month", "eligible": ["max", "enterprise"], "requires": "ORION CRM", "detail": "Dashboards and reports.", "quota": "Unlimited, fair use"},
    {"id": "automation", "group": "ORION", "name": "Automation", "price_inr": 1499, "unit": "per 10,000 runs / month", "eligible": ["max", "enterprise"], "requires": "ORION CRM",
     "detail": "Workflow automation on AakaarIO's own engine.", "quota": "10,000 runs per pack"},
    {"id": "conn_std", "group": "Connectors", "name": "Standard connector", "price_inr": 499, "unit": "per connector / month", "eligible": ["pro", "max"], "included_in": ["enterprise", "ecosystem"],
     "detail": "Slack, Notion and similar app connectors beyond the plan allocation.", "quota": "1 connector each"},
    {"id": "conn_prem", "group": "Connectors", "name": "Premium connector", "price_inr": 999, "unit": "per connector / month", "eligible": ["pro", "max"], "included_in": ["enterprise", "ecosystem"],
     "detail": "Jira, Salesforce and Tally-class APIs.", "quota": "1 connector each"},
    {"id": "storage_basic", "group": "Storage", "name": "Storage Optimisation Basic", "price_inr": 599, "unit": "per month", "eligible": ["pro", "max"], "detail": "Storage tiering, compaction and cost optimisation.", "quota": None},
    {"id": "storage_pro", "group": "Storage", "name": "Storage Optimisation Pro", "price_inr": 999, "unit": "per month", "eligible": ["pro", "max"], "detail": "Storage tiering, compaction and cost optimisation.", "quota": None},
    {"id": "storage_max", "group": "Storage", "name": "Storage Optimisation Max", "price_inr": 1799, "unit": "per month", "eligible": ["pro", "max"], "detail": "Storage tiering, compaction and cost optimisation.", "quota": None},
    {"id": "data_belt", "group": "Data Belt", "name": "Data Belt Core", "price_inr": 25000, "from": True, "unit": "per month", "eligible": ["max", "enterprise"], "included_in": ["ecosystem"],
     "detail": "Ingestion, ETL/ELT, transformation, quality, schema management and lakehouse.", "quota": "≤200 GB stored · ≤6 connectors · daily batch · no CDC/streaming"},
]

DATA_BELT_CONFIGS = [
    {"id": "core", "name": "Core", "price_inr": 25000, "from": True, "volume": "≤200 GB", "connectors": "≤6", "runs": "Daily batch", "cdc": False, "streaming": False},
    {"id": "growth", "name": "Growth", "price_inr": 68000, "volume": "≈1,000 GB", "connectors": "≈15", "runs": "6 runs/day", "cdc": True, "streaming": False},
    {"id": "scale", "name": "Scale", "price_inr": 236000, "volume": "≈5,000 GB", "connectors": "≈40", "runs": "24 runs/day", "cdc": True, "streaming": True},
]

ORION = {
    "standalone": [
        {"id": "orion_basic", "name": "ORION Basic", "price": "₹8,000–₹12,000 / month", "price_usd": "from $99", "users": "10 included (₹700/user extra, up to 25)",
         "nova": "Nova AI Basic — 500 queries/month", "workforce": "10 seats", "intelligence": "Basic reports", "automation": "Add-on",
         "connectors": "Basic connectors + Git; others as add-ons", "support": "Email, 24-hour response"},
        {"id": "orion_pro", "name": "ORION Pro", "price": "≈ ₹20,000+ / month", "price_usd": "from $259", "users": "20 included (₹900/user extra, up to 60)",
         "nova": "Nova AI Pro — 2,000 queries/month", "workforce": "20 seats", "intelligence": "Pro — 10–15 reports/dashboards", "automation": "10,000 runs/month included",
         "connectors": "Google Workspace, Microsoft 365, Git; Slack/Jira/Notion/MCP as add-ons", "support": "Priority chat, 4-business-hour response"},
    ],
    "boundaries": [
        "ORION is a capability inside higher AakaarIO plans, not a separate AakaarIO tier.",
        "Enterprise includes the ORION package: CRM, Nova AI (Pro-level), Workforce, Intelligence, Automation and business connectors.",
        "Ecosystem includes ORION Max/Extreme and Nova AI Max.",
        "Max does not include ORION — ORION CRM is an eligible add-on.",
        "Data Belt is priced separately unless a plan includes it (Ecosystem).",
        "Above 60 ORION users, Data Belt at scale, SLA or dedicated infrastructure → AakaarIO Enterprise.",
    ],
}

# Reference credit ranges for the estimator (sheet 'Credit Model'). Estimates.
CREDIT_TASKS = [
    {"id": "small", "label": "Small edits", "example": "A quick edit, fix or copy change", "min": 1, "max": 3},
    {"id": "normal", "label": "Pages and forms", "example": "A new page, form or endpoint", "min": 5, "max": 15},
    {"id": "large", "label": "Larger multi-file features", "example": "A module with several files and tests", "min": 15, "max": 40},
    {"id": "complex", "label": "Complex multi-agent builds", "example": "A full app: Blueprint, Backend, Frontend and Boss", "min": 40, "max": 100, "open_ended": True},
]

# Billing policies (docx §16). `enforced` is False until the billing system
# that applies them exists — the page labels them accordingly.
POLICIES = [
    {"id": "upgrade", "title": "Upgrades", "rule": "Take effect immediately. Unused days are pro-rated as credit and the higher plan's credits are granted pro-rated for the rest of the cycle.", "enforced": False},
    {"id": "downgrade", "title": "Downgrades", "rule": "Take effect at the next cycle. Apps above the lower plan's live-app limit are paused, never deleted, with a 30-day grace period to export.", "enforced": False},
    {"id": "credits_change", "title": "Credits on plan change", "rule": "Unused credits don't carry to a lower plan.", "enforced": False},
    {"id": "rollover", "title": "Credit rollover", "rule": "Start and Starter credits don't roll over. Pro and Max carry up to 20% of monthly credits for one month.", "enforced": False},
    {"id": "addons_change", "title": "Add-ons on plan change", "rule": "Add-ons the new plan isn't eligible for end at the cycle end; their data is kept for 30 days.", "enforced": False},
    {"id": "failed_payment", "title": "Failed payments", "rule": "7-day grace period, then read-only mode. Apps keep running for 14 days, then the account is suspended. Customer data is never deleted for non-payment before 60 days.", "enforced": False},
    {"id": "tax", "title": "Taxes", "rule": "Prices exclude taxes. GST at 18% is added for customers in India; international tax treatment depends on your location.", "enforced": True},
]

DEVELOPER_COMPARISON = {"developer_inr_year": [600000, 1800000], "plan": "pro"}
