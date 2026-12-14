"""The AakaarIO price book — plans, prices, credits, entitlements, add-ons,
ORION and Data Belt, as data. Versioned; every screen reads it from here.

Source of truth: Doc/Aakaario_Pricing_Architecture.(docx|xlsx) and
Doc/ORION_Pricing_Architecture.xlsx (figures checked 19 Sep 2026).

Builder is the one plan that is NOT in the documents: its price, credits and
entitlements come from economics.BUILDER_PROPOSED (see docs/PRICING.md). It is
published and sold online like Starter and Pro.

Feature states: included · limited · manual · addon · optional · custom · none
"""

from __future__ import annotations

VERSION = "2026-12-14.1"
EFFECTIVE_FROM = "2026-12-14"
SOURCES = ["Aakaario_Pricing_Architecture.docx", "Aakaario_Pricing_Architecture.xlsx", "ORION_Pricing_Architecture.xlsx"]
ANNUAL_DISCOUNT = 0.20
GST_RATE = 0.18
CURRENCIES = ("INR", "USD")
INTERVALS = ("month", "year")

PLAN_ORDER = ["start", "starter", "builder", "pro", "max", "enterprise", "ecosystem"]
SELF_SERVE = ["start", "starter", "builder", "pro"]

# Plans without online checkout route to a stored request. Starter, Builder, Pro and Max are
# bought online (Razorpay, INR, monthly — billing/checkout.py); the page offers
# checkout only while payments are switched on, and falls back to the request.
_NO_CHECKOUT = {"available": False, "provider": None, "price_ids": {"INR": {"month": None, "year": None}, "USD": {"month": None, "year": None}},
                "reason": "Online checkout isn't live yet — request access and we'll set your plan up."}
_ONLINE = {**_NO_CHECKOUT, "available": True, "provider": "razorpay", "currencies": ["INR"], "intervals": ["month"],
           "reason": "Online checkout is monthly, in INR — request access for annual or USD billing."}
PLAN_TERM_DAYS = 30   # one paid month of a plan bought online
PLAN_GRACE_DAYS = 3   # after that, the plan stays on in `grace` before falling back to Start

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
        "checkout": _ONLINE,
    },
    "builder": {
        "name": "Builder", "status": "published", "group": "self_serve",
        "audience": "Builders who need more than interfaces, before the full production workflow", "tagline": "Build more than interfaces.",
        "price": {"INR": 7499, "USD": 99}, "from": False,
        "credits": {"amount": 2500, "period": "month", "note": "Resets monthly"},
        "rollover": "none", "topup_inr": 3.40, "live_apps": 1,
        "highlights": ["Frontend and Blueprint agents", "Backend Agent for basic APIs and data models (limited)", "Boss Agent orchestration for supported tasks (limited)", "1 basic deployment"],
        "restrictions": ["No Maintenance L1, custom domain, Git or priority support — those are Pro", "Backend generation and integrations are limited"],
        "support": "Email (best effort)",
        "cta": {"label": "Get Builder", "action": "request_access"},
        "checkout": _ONLINE,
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
        "checkout": _ONLINE,
    },
    "max": {
        "name": "Max", "status": "published", "group": "advanced",
        "audience": "Advanced AakaarIO users and growing businesses", "tagline": "Advanced AakaarIO.",
        "price": {"INR": 24999, "USD": 339}, "from": True,
        "credits": {"amount": 10000, "period": "month", "from": True, "note": "Up to 20% rolls over for one month"},
        "rollover": "20% cap, one month", "topup_inr": 3.00, "live_apps": 4,
        "highlights": ["Everything in Pro, with higher AI usage", "ORION CRM included (ORION Basic, 10 Workforce seats)", "Advanced deployment, higher limits and AI debugging", "Maintenance L2 and SEO L2", "Advanced integrations and automation"],
        "restrictions": ["Nova AI, more Workforce seats and Automation are ORION add-ons", "Data Belt is an add-on (from ₹25,000/month)"],
        "support": "Priority support",
        "cta": {"label": "Get Max", "action": "request_access"},
        "checkout": {**_ONLINE, "reason": "Max is sold online at its base price, monthly, in INR — talk to us for more credits, annual or USD billing."},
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
CATEGORIES = [("build", "Build"), ("deploy", "Deploy"), ("maintain", "Maintain"), ("orion", "ORION"), ("data", "Data"), ("support", "Support & administration")]

FEATURES = [
    # ── Build
    _row("frontend", "Frontend Agent", "build", {"start": (I, "Within the 500 one-time credits"), "starter": (I,), "builder": (I,), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    _row("blueprint", "Blueprint Agent", "build", {"start": (I,), "starter": (I,), "builder": (I,), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    _row("backend", "Backend Agent", "build", {"start": (N,), "starter": (M, "You build the backend yourself"), "builder": (L, "Basic APIs and data models"), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    _row("boss", "Boss Agent", "build", {"start": (N,), "starter": (N,), "builder": (L, "Orchestration for supported tasks"), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)},
         tip="Quality gate plus workload and credit estimation before a task runs."),
    _row("database", "Database generation", "build", {"start": (N,), "starter": (M,), "builder": (L, "Basic data models"), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    _row("api", "API generation", "build", {"start": (N,), "starter": (M,), "builder": (L, "Basic APIs"), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    _row("auth", "Authentication generation", "build", {"start": (N,), "starter": (M,), "builder": (N, "Pro and above"), "pro": (I, "JWT + RBAC"), "max": (I, "JWT + RBAC"), "enterprise": (I,), "ecosystem": (I,)}),
    _row("modify", "AI code modification", "build", {"start": (L, "Frontend/UI changes only"), "starter": (L, "Frontend/UI changes only"), "builder": (L, "Frontend and basic backend"), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    _row("debug", "AI debugging", "build", {"start": (N,), "starter": (N,), "builder": (N, "Pro and above"), "pro": (I,), "max": (I, "Advanced debugging"), "enterprise": (I,), "ecosystem": (I,)}),
    # ── Deploy
    _row("preview", "Project preview", "deploy", {"start": (L, "Basic preview"), "starter": (I,), "builder": (L, "Limited preview and test environments"), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    _row("deploy", "Deployment engine", "deploy", {"start": (N,), "starter": (L, "Basic: static/edge"), "builder": (L, "1 basic deployment"), "pro": (I, "3–4 deployments/month"), "max": (I, "Higher limits"), "enterprise": (I, "Advanced"), "ecosystem": (I, "Advanced")}),
    _row("live_apps", "Live apps", "deploy", {"start": (N,), "starter": (L, "1 app"), "builder": (L, "1 app"), "pro": (L, "3 apps"), "max": (L, "4 apps"), "enterprise": (C,), "ecosystem": (C,)}),
    _row("domain", "Custom domain", "deploy", {"start": (N,), "starter": (N, "aakaario.app subdomain"), "builder": (N, "aakaario.app subdomain"), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    _row("git", "Git integration", "deploy", {"start": (N,), "starter": (M, "Manual export"), "builder": (M, "Manual export"), "pro": (I,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    _row("adv_deploy", "Advanced deployment", "deploy", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (N,), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    # ── Maintain
    _row("maint", "Maintenance", "maintain", {"start": (N,), "starter": (A, "L1 ₹500 or L2 ₹1,500 per app"), "builder": (A, "L1 or L2 per app"), "pro": (I, "L1"), "max": (I, "L2"), "enterprise": (C, "L3, human-led"), "ecosystem": (C, "L3, human-led")},
         tip="L1: weekly dependency scan, uptime probe, automated patch PRs. L2: daily scanning, auto-fix PRs, performance tuning, a 30-minute monthly human review. L3: human-led with SLA and incident response."),
    _row("seo", "SEO optimisation", "maintain", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (I, "L1"), "max": (I, "L2"), "enterprise": (I, "Advanced"), "ecosystem": (I, "Advanced")}),
    _row("monitoring", "Production monitoring", "maintain", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (L, "Uptime probe via Maintenance L1"), "max": (L, "Daily scans via Maintenance L2"), "enterprise": (I,), "ecosystem": (I,)}),
    _row("integrations", "Advanced integrations", "maintain", {"start": (N,), "starter": (N,), "builder": (L, "Limited backend integrations"), "pro": (L, "Business connectors as add-ons"), "max": (I,), "enterprise": (I,), "ecosystem": (I,)}),
    # ── ORION
    _row("crm", "ORION CRM", "orion", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (N,), "max": (I, "ORION Basic included"), "enterprise": (I, "Full CRM"), "ecosystem": (I, "ORION Max/Extreme")}),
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
    _row("support", "Support channel", "support", {"start": (L, "Community and docs"), "starter": (L, "Email, best effort"), "builder": (L, "Email, best effort"), "pro": (I, "Priority"), "max": (I, "Priority"), "enterprise": (I, "Priority enterprise, shared CSM"), "ecosystem": (I, "Dedicated support engineer")}),
    _row("response", "Response-time commitment", "support", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (N,), "max": (N,), "enterprise": (C, "By contract"), "ecosystem": (C, "By contract")},
         tip="Self-serve plans have no published response-time commitment."),
    _row("sla", "SLA", "support", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (N,), "max": (L, "Best-effort 99.5% target"), "enterprise": (I, "99.9% target"), "ecosystem": (I, "99.95% target, dedicated escalation")},
         tip="Uptime targets, not guarantees on self-serve. Contractual SLA terms are agreed per Enterprise/Ecosystem contract."),
    _row("architecture", "Custom architecture", "support", {"start": (N,), "starter": (N,), "builder": (N,), "pro": (N,), "max": (N,), "enterprise": (C, "Scoped"), "ecosystem": (C, "Scoped")}),
]

# ── Universal add-ons (sheet 'Universal Add-ons' + ORION 'Add-ons') ────────
# orion          ORION plans (orion_basic / orion_pro) that may buy it — for a workspace
#                with ORION CRM this follows the ORION pricing sheet, not the AakaarIO plan
# orion_included ORION plans that already include it
# category      the section's filter
# billing       recurring (per month) · quote (priced after a workload assessment)
# tier_group    tiers in one group are exclusive — one active at a time
# per_app       priced per selected app (quantity = number of apps)
# max_qty       how many of one add-on a single order may carry
ADDON_CATEGORIES = [
    ("maintenance", "Maintenance"), ("ai", "AI Intelligence"), ("workforce", "Workforce"), ("intelligence", "Intelligence & Analytics"),
    ("storage", "Storage Optimisation"), ("automation", "Automation"), ("integrations", "Integrations"), ("data_belt", "Data Belt"),
]

ADDONS = [
    {"id": "maint_l1", "category": "maintenance", "name": "Maintenance L1", "price_inr": 500, "unit": "per app / month", "billing": "recurring",
     "per_app": True, "tier_group": "maintenance", "eligible": ["starter", "builder"], "included_in": ["pro"],
     "detail": "Weekly dependency scan, uptime probe and automated patch PRs for each app you select.", "quota": None},
    {"id": "maint_l2", "category": "maintenance", "name": "Maintenance L2", "price_inr": 1500, "unit": "per app / month", "billing": "recurring",
     "per_app": True, "tier_group": "maintenance", "eligible": ["starter", "builder", "pro"], "included_in": ["max"],
     "detail": "Daily scanning, auto-fix PRs, performance tuning and a 30-minute monthly human review for each app you select.", "quota": None},
    {"id": "nova_pro", "orion": ["orion_basic"], "orion_included": ["orion_pro"], "category": "ai", "name": "Nova AI Pro", "price_inr": 1000, "unit": "per month", "billing": "recurring", "tier_group": "nova", "meter": "nova_queries",
     "eligible": ["max"], "included_in": ["enterprise"], "requires": "ORION CRM",
     "detail": "AI search and business intelligence over your ORION data.", "quota": "1,000 queries / month", "allowance": 1000},
    {"id": "nova_max", "orion": ["orion_pro"], "category": "ai", "name": "Nova AI Max", "price_inr": 2500, "unit": "per month", "billing": "recurring", "tier_group": "nova", "meter": "nova_queries",
     "eligible": ["max", "enterprise"], "included_in": ["ecosystem"], "requires": "ORION CRM",
     "detail": "Context-aware analytics, deeper automation and cross-source understanding.", "quota": "2,000 queries / month · ₹1.50 per query over", "allowance": 2000, "overage_inr": 1.50},
    {"id": "wf_10", "orion": ["orion_basic", "orion_pro"], "category": "workforce", "name": "Workforce +10 seats", "price_inr": 1000, "unit": "per month", "billing": "recurring", "seats": 10, "max_qty": 10,
     "eligible": ["max", "enterprise"], "requires": "ORION CRM", "detail": "Ten more Workforce seats beyond the 10 included with ORION CRM.", "quota": "+10 seats per pack"},
    {"id": "wf_25", "orion": ["orion_basic", "orion_pro"], "category": "workforce", "name": "Workforce +25 seats", "price_inr": 2000, "unit": "per month", "billing": "recurring", "seats": 25, "max_qty": 10,
     "eligible": ["max", "enterprise"], "requires": "ORION CRM", "detail": "Twenty-five more Workforce seats beyond the 10 included with ORION CRM.", "quota": "+25 seats per pack"},
    {"id": "wf_50", "orion": ["orion_basic", "orion_pro"], "category": "workforce", "name": "Workforce +50 seats", "price_inr": 3000, "unit": "per month", "billing": "recurring", "seats": 50, "max_qty": 10,
     "eligible": ["max", "enterprise"], "requires": "ORION CRM", "detail": "Fifty more Workforce seats beyond the 10 included with ORION CRM.", "quota": "+50 seats per pack"},
    {"id": "intel_pro", "orion": ["orion_basic"], "orion_included": ["orion_pro"], "category": "intelligence", "name": "Intelligence Pro", "price_inr": 599, "unit": "per month", "billing": "recurring", "tier_group": "intelligence",
     "eligible": ["max"], "included_in": ["enterprise"], "requires": "ORION CRM", "detail": "Dashboards and reports over your ORION data.", "quota": "10–15 reports / dashboards"},
    {"id": "intel_max", "orion": ["orion_pro"], "category": "intelligence", "name": "Intelligence Max", "price_inr": 999, "unit": "per month", "billing": "recurring", "tier_group": "intelligence",
     "eligible": ["max", "enterprise"], "requires": "ORION CRM", "detail": "Dashboards and reports without a fixed count.", "quota": "Unlimited reports, subject to fair use"},
    {"id": "storage_basic", "orion": ["orion_basic", "orion_pro"], "category": "storage", "name": "Storage Optimisation Basic", "price_inr": 599, "unit": "per month", "billing": "recurring", "tier_group": "storage",
     "eligible": ["pro", "max"], "detail": "Storage tiering, compaction and cost optimisation.", "quota": None},
    {"id": "storage_pro", "orion": ["orion_basic", "orion_pro"], "category": "storage", "name": "Storage Optimisation Pro", "price_inr": 999, "unit": "per month", "billing": "recurring", "tier_group": "storage",
     "eligible": ["pro", "max"], "detail": "Storage tiering, compaction and cost optimisation.", "quota": None},
    {"id": "storage_max", "orion": ["orion_pro"], "category": "storage", "name": "Storage Optimisation Max", "price_inr": 1799, "unit": "per month", "billing": "recurring", "tier_group": "storage",
     "eligible": ["pro", "max"], "detail": "Storage tiering, compaction and cost optimisation.", "quota": None},
    {"id": "automation", "orion": ["orion_basic", "orion_pro"], "category": "automation", "name": "Automation runs", "price_inr": 1499, "unit": "per 10,000 runs / month", "billing": "recurring", "max_qty": 20,
     "meter": "automation_runs", "runs": 10000, "eligible": ["max", "enterprise"], "requires": "ORION CRM",
     "detail": "Workflow automation on AakaarIO's own engine. Each pack adds 10,000 runs a month.", "quota": "10,000 runs per pack / month"},
    {"id": "conn_std", "orion": ["orion_basic", "orion_pro"], "category": "integrations", "name": "Standard connector", "price_inr": 499, "unit": "per connector / month", "billing": "recurring", "max_qty": 20,
     "eligible": ["pro", "max"], "included_in": ["enterprise", "ecosystem"], "connectors": ["Slack", "Notion", "Google Workspace", "Microsoft 365", "MCP connectors"],
     "authorization": "Each connector is authorised with the provider (OAuth). Google restricted scopes need Google's CASA review first.",
     "detail": "App and MCP connectors beyond your plan's allocation.", "quota": "1 connector each"},
    {"id": "conn_prem", "orion": ["orion_basic", "orion_pro"], "category": "integrations", "name": "Premium connector", "price_inr": 999, "unit": "per connector / month", "billing": "recurring", "max_qty": 20,
     "eligible": ["pro", "max"], "included_in": ["enterprise", "ecosystem"], "connectors": ["Jira", "Salesforce", "Tally-class APIs"],
     "authorization": "Each connector is authorised with the provider (OAuth or API key).",
     "detail": "Premium app connectors with heavier APIs.", "quota": "1 connector each"},
    {"id": "whatsapp", "orion": ["orion_basic", "orion_pro"], "category": "integrations", "name": "WhatsApp Business connector", "price_inr": 999, "unit": "per month", "billing": "recurring",
     "eligible": ["max", "enterprise", "ecosystem"], "requires": "ORION CRM", "passthrough": "Meta message fees at cost +15% (marketing ≈ ₹1.00, utility ≈ ₹0.13 per message)",
     "detail": "WhatsApp inbox, templates and campaigns in ORION. Meta's per-message fees are billed separately at cost +15%.", "quota": "1 business number"},
    {"id": "data_belt", "category": "data_belt", "name": "Data Belt Core", "price_inr": 25000, "from": True, "unit": "per month", "billing": "quote", "config": "core",
     "eligible": ["max", "enterprise"], "included_in": ["ecosystem"],
     "detail": "Ingestion, ETL/ELT, transformation, quality, schema management and lakehouse — the entry configuration.", "quota": "≤200 GB stored · ≤6 connectors · daily batch · no CDC/streaming"},
    {"id": "data_belt_growth", "category": "data_belt", "name": "Data Belt Growth", "price_inr": 68000, "unit": "per month", "billing": "quote", "config": "growth",
     "eligible": ["max", "enterprise"], "included_in": ["ecosystem"],
     "detail": "A larger reference configuration, with change data capture.", "quota": "≈1,000 GB · ≈15 connectors · 6 runs/day · CDC"},
    {"id": "data_belt_scale", "category": "data_belt", "name": "Data Belt Scale", "price_inr": 236000, "unit": "per month", "billing": "quote", "config": "scale",
     "eligible": ["max", "enterprise"], "included_in": ["ecosystem"],
     "detail": "The largest reference configuration, with CDC and streaming.", "quota": "≈5,000 GB · ≈40 connectors · 24 runs/day · CDC + streaming"},
]

# How add-ons behave once bought (configurable; applied by billing/checkout.py)
ADDON_POLICY = {
    "period_days": 30,               # one billing period
    "cancellation": "period_end",    # stays active until the end of the paid period
    "quantity_change": "next_period",  # takes effect at the next renewal
    "renewal": "manual",             # each period is paid for (no stored-card auto-charge yet)
    "notify_at": 0.8,                # usage warning threshold for metered add-ons
    "orion_seats_included": 10,      # Workforce seats that come with ORION CRM
    "orion_seat_cap": {"max": 60},   # ORION boundary: above 60 users → Enterprise (contract)
    "pending_order_minutes": 30,     # an unpaid order is abandoned after this
}

# Extra AI credits — separate from add-ons. Per-plan rates live on PLANS[*].topup_inr.
CREDIT_TOPUP = {"min_qty": 100, "max_qty": 100000, "step": 50}

# What moves a Data Belt quote (the pricing documents' Data Belt drivers)
DATA_BELT_DRIVERS = ["Data volume stored and processed", "Number of source connectors", "Compute for transformations",
                     "Pipeline frequency", "Change data capture (CDC)", "Streaming", "Infrastructure needs"]

DATA_BELT_CONFIGS = [
    {"id": "core", "name": "Core", "price_inr": 25000, "from": True, "volume": "≤200 GB", "connectors": "≤6", "runs": "Daily batch", "cdc": False, "streaming": False},
    {"id": "growth", "name": "Growth", "price_inr": 68000, "volume": "≈1,000 GB", "connectors": "≈15", "runs": "6 runs/day", "cdc": True, "streaming": False},
    {"id": "scale", "name": "Scale", "price_inr": 236000, "volume": "≈5,000 GB", "connectors": "≈40", "runs": "24 runs/day", "cdc": True, "streaming": True},
]

# ORION on its own, for a whole company: paid by the month or the year, GST already
# inside the price. It opens ORION and nothing else — no AakaarIO plan, no AI credits.
# Sold online by billing/checkout.py; Max, Enterprise and Ecosystem still include ORION.
#   users      people included (Workforce seat packs add more)
#   max_users  the most people the plan can hold, packs included
ORION_PLANS = {
    "orion_basic": {"name": "ORION Basic", "price_inr": {"month": 800, "year": 8000}, "users": 10, "max_users": 25},
    "orion_pro": {"name": "ORION Pro", "price_inr": {"month": 1800, "year": 18000}, "users": 20, "max_users": 60},
}
# days in one paid term, and how long before its end it can be renewed
ORION_TERMS = {"month": {"days": 30, "renew_days": 7}, "year": {"days": 365, "renew_days": 30}}
# what a subscription row is called → (plan, term)
ORION_SUBS = {**{p: (p, "year") for p in ORION_PLANS}, **{f"{p}_month": (p, "month") for p in ORION_PLANS}}


def _orion_offer(pid: str, **includes) -> dict:
    y = ORION_PLANS[pid]
    return {"id": pid, "name": y["name"], "price_inr": y["price_inr"], "gst_included": True,
            "users": f"{y['users']} people included; Workforce packs add more, up to {y['max_users']}", **includes}


ORION = {
    "standalone": [
        _orion_offer("orion_basic", nova="Nova AI Basic — 500 queries/month", workforce="10 seats", intelligence="Basic reports", automation="Add-on",
                     connectors="Basic connectors + Git; others as add-ons", support="Email, 24-hour response"),
        _orion_offer("orion_pro", nova="Nova AI Pro — 2,000 queries/month", workforce="20 seats", intelligence="Pro — 10–15 reports/dashboards", automation="10,000 runs/month included",
                     connectors="Google Workspace, Microsoft 365, Git; Slack/Jira/Notion/MCP as add-ons", support="Priority chat, 4-business-hour response"),
    ],
    "boundaries": [
        "ORION Basic and Pro can be bought on their own, by the month or the year, for your whole company. They open ORION only — building apps needs an AakaarIO plan.",
        "Enterprise includes the ORION package: CRM, Nova AI (Pro-level), Workforce, Intelligence, Automation and business connectors.",
        "Ecosystem includes ORION Max/Extreme and Nova AI Max.",
        "Max includes ORION CRM at the ORION Basic level; Nova AI, extra seats and Automation are add-ons.",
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
    {"id": "tax", "title": "Taxes", "rule": "Prices exclude taxes, except ORION Basic and Pro bought on their own, which already include GST. GST at 18% is added for customers in India; international tax treatment depends on your location.", "enforced": True},
]

DEVELOPER_COMPARISON = {"developer_inr_year": [600000, 1800000], "plan": "pro"}
