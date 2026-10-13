# app/maintenance/insights.py
#
# Personalized dashboards, infrastructure & cost (estimates), reports.
#
#   widgets      a widget DISPLAYS data; a component COLLECTS it. Each widget
#                names the component(s) it needs — the API says whether they're
#                installed, and the UI shows "not installed" instead of an
#                empty chart. Layout (which widgets, in which order) is saved
#                per project; the default comes from installed components.
#   infra        Deployer.io apps: real traffic, bandwidth, storage, build
#                minutes and releases (Site Host data). Monthly cost is an
#                ESTIMATE from unit prices the owner sets — labelled as such.
#                External sites: needs a hosting-provider integration.
#   reports      daily / weekly summary: uptime, incidents, time to resolve,
#                repairs, API usage & spend, releases. On demand, or a weekly
#                digest through the project's notification channels.

from __future__ import annotations

from datetime import timedelta
from typing import Optional

from sqlmodel import select

from app.maintenance.models import MaintCheck, MaintComponent, MaintIncident, MaintNotice, MaintProject, MaintRepair, MaintUsage, iso, utcnow
from app.maintenance.service import MaintError, log_activity, session

WIDGETS = {
    "health": {"title": "Health summary", "requires": [], "size": "wide"},
    "uptime": {"title": "Availability & response time", "requires": ["uptime"], "size": "wide"},
    "incidents": {"title": "Recent incidents", "requires": [], "size": "half"},
    "approvals": {"title": "Waiting for approval", "requires": [], "size": "half"},
    "activity": {"title": "Recent activity", "requires": [], "size": "half"},
    "components": {"title": "Component status", "requires": [], "size": "half"},
    "api_spend": {"title": "API spend & budget", "requires": ["api_usage"], "size": "half"},
    "api_traffic": {"title": "API requests & errors", "requires": ["api_usage"], "size": "half"},
    "releases": {"title": "Releases", "requires": ["deployment"], "size": "wide"},
    "infrastructure": {"title": "Hosting usage & cost", "requires": [], "size": "half"},
    "database": {"title": "Database health", "requires": ["database"], "size": "half"},
    "servers": {"title": "Server metrics", "requires": ["infrastructure"], "size": "half"},
    "vulnerabilities": {"title": "Vulnerable packages", "requires": ["dependencies"], "size": "half"},
    "store": {"title": "Store alerts", "requires": ["commerce"], "size": "half"},
    "jobs": {"title": "Job heartbeats", "requires": ["heartbeat"], "size": "half"},
    "certificates": {"title": "Certificates & domain", "requires_any": ["ssl", "domain_expiry"], "requires": [], "size": "half"},
    "frontend": {"title": "Frontend errors", "requires": ["frontend"], "size": "half"},
    "setup": {"title": "Setup checklist", "requires": [], "size": "wide"},
}


def _installed(project_id: str) -> set:
    with session() as s:
        return {c.kind for c in s.exec(select(MaintComponent).where(MaintComponent.project_id == project_id)).all()}


def _widget_status(key: str, installed: set) -> dict:
    w = WIDGETS[key]
    missing = [k for k in w["requires"] if k not in installed]
    if w.get("requires_any") and not (installed & set(w["requires_any"])):
        missing = w["requires_any"][:1]
    return {"key": key, "title": w["title"], "size": w["size"], "requires": w["requires"] or w.get("requires_any", []), "ready": not missing, "missing": missing}


def default_layout(installed: set) -> list:
    keys = ["health", "setup", "uptime"]
    for k, need in (("api_spend", "api_usage"), ("api_traffic", "api_usage"), ("store", "commerce"), ("jobs", "heartbeat"), ("frontend", "frontend"),
                    ("database", "database"), ("servers", "infrastructure"), ("vulnerabilities", "dependencies")):
        if need in installed:
            keys.append(k)
    keys += ["incidents", "activity", "components"]
    if installed & {"ssl", "domain_expiry"}:
        keys.append("certificates")
    if "deployment" in installed:
        keys += ["infrastructure", "releases"]
    return keys


def dashboard(project_id: str) -> dict:
    from app.maintenance.usage import get_prefs

    installed = _installed(project_id)
    prefs = get_prefs(project_id)
    layout = [k for k in (prefs.dashboard or default_layout(installed)) if k in WIDGETS]
    return {"layout": [_widget_status(k, installed) for k in layout], "available": [_widget_status(k, installed) for k in WIDGETS if k not in layout], "customised": bool(prefs.dashboard)}


def save_dashboard(a, keys: list) -> dict:
    from app.maintenance.usage import save_prefs

    a.need("manage_components")
    clean = [k for k in dict.fromkeys(keys or []) if k in WIDGETS][:20]
    save_prefs(a.project.id, dashboard=clean)
    log_activity(a.project.id, "settings", f"Dashboard customised ({len(clean)} widgets)", a.actor)
    return dashboard(a.project.id)


# ── infrastructure (Deployer.io apps) ───────────────────────────────────────
DEFAULT_RATES = {"bandwidth_gb": None, "storage_gb_month": None, "build_minute": None, "requests_million": None}


def _measured(project_id: str, since) -> dict:
    """Availability and response times from our own uptime checks (any host)."""
    with session() as s:
        ids = [c.id for c in s.exec(select(MaintComponent).where(MaintComponent.project_id == project_id, MaintComponent.kind == "uptime")).all()]
        checks = s.exec(select(MaintCheck).where(MaintCheck.component_id.in_(ids or [""]), MaintCheck.checked_at >= since)).all()  # type: ignore[attr-defined]
    lat = sorted(c.latency_ms for c in checks if c.latency_ms)
    return {"checks_30d": len(checks), "uptime_pct_30d": round(100 * sum(c.ok for c in checks) / len(checks), 2) if checks else None,
            "avg_ms_30d": int(sum(lat) / len(lat)) if lat else None, "p95_ms_30d": lat[int(len(lat) * 0.95) - 1] if len(lat) >= 2 else None}


def _bills(cost_rates: dict, now) -> dict:
    bills = sorted((cost_rates or {}).get("bills") or [], key=lambda b: b.get("month", ""), reverse=True)
    month = now.strftime("%Y-%m")
    last = (now.replace(day=1) - timedelta(days=1)).strftime("%Y-%m")
    return {"items": bills[:36], "this_month_usd": round(sum(b["amount_usd"] for b in bills if b.get("month") == month), 2),
            "last_month_usd": round(sum(b["amount_usd"] for b in bills if b.get("month") == last), 2), "label": "billed — entered by you from your provider's invoices"}


def infrastructure(project: MaintProject) -> dict:
    from app.maintenance.usage import get_prefs

    stored = get_prefs(project.id).cost_rates or {}
    rates = {**DEFAULT_RATES, **{k: v for k, v in stored.items() if k in DEFAULT_RATES}}
    now = utcnow()
    common = {"measured": _measured(project.id, now - timedelta(days=30)), "bills": _bills(stored, now), "rates": rates}
    if project.source != "deployer" or not project.site_project_id:
        return {"available": True, "hosting": "external", "host": project.hosting or None, "usage": None, "cost": None, **common,
                "reason": "Hosted outside Deployer.io: server usage (bandwidth, storage, builds) isn't visible to us. Shown here: what our checks measure, and the hosting bills you record."}
    from app.sitehost.models import Deployment, DeployStatus, DeployTarget, UsageDay

    since = utcnow() - timedelta(days=30)
    with session() as s:
        targets = s.exec(select(DeployTarget).where(DeployTarget.project_id == project.site_project_id, DeployTarget.owner_uid == project.owner_uid)).all()
        tids = [t.id for t in targets]
        days = s.exec(select(UsageDay).where(UsageDay.target_id.in_(tids or [""]), UsageDay.day >= since.strftime("%Y-%m-%d"))).all()  # type: ignore[attr-defined]
        deps = s.exec(select(Deployment).where(Deployment.project_id == project.site_project_id, Deployment.owner_uid == project.owner_uid)).all()

    def aware(dt):
        return dt.replace(tzinfo=since.tzinfo) if dt is not None and dt.tzinfo is None else dt

    requests = sum(d.requests for d in days)
    nbytes = sum(d.bytes for d in days)
    stored = sum(d.total_bytes for d in deps if d.status in (DeployStatus.LIVE.value, DeployStatus.SUPERSEDED.value))
    recent = [d for d in deps if aware(d.created_at) >= since]
    build_min = sum((aware(d.finished_at) - aware(d.started_at)).total_seconds() / 60 for d in recent if d.mode == "build" and d.started_at and d.finished_at)
    per_env = {}
    for t in targets:
        per_env[t.env] = {"requests": sum(d.requests for d in days if d.target_id == t.id), "bytes": sum(d.bytes for d in days if d.target_id == t.id), "live": bool(t.active_deployment_id)}
    usage = {"requests_30d": requests, "bandwidth_gb_30d": round(nbytes / 1e9, 4), "storage_gb": round(stored / 1e9, 4), "storage_bytes": stored, "bandwidth_bytes_30d": nbytes, "build_minutes_30d": round(build_min, 1),
             "releases_30d": len(recent), "failed_releases_30d": sum(d.status == DeployStatus.FAILED.value for d in recent), "by_env": per_env}
    parts, missing = {}, []
    for label, qty, rate_key in (("Bandwidth", usage["bandwidth_gb_30d"], "bandwidth_gb"), ("Storage", usage["storage_gb"], "storage_gb_month"), ("Builds", usage["build_minutes_30d"], "build_minute"), ("Requests", requests / 1e6, "requests_million")):
        if rates.get(rate_key) is None:
            missing.append(rate_key)
        else:
            parts[label] = round(qty * float(rates[rate_key]), 4)
    cost = {"estimated": True, "monthly_usd": round(sum(parts.values()), 2) if parts else None, "parts": parts, "missing_rates": missing,
            "note": "Estimate from your unit prices — not a provider bill."}
    return {"available": True, "hosting": "deployer", "usage": usage, "cost": cost, **common}


def set_rates(a, rates: dict) -> dict:
    from app.maintenance.usage import save_prefs

    from app.maintenance.usage import get_prefs

    a.need("change_policies")
    clean = {}
    for k in DEFAULT_RATES:
        v = (rates or {}).get(k)
        try:
            clean[k] = None if v in (None, "") else max(0.0, float(v))
        except (TypeError, ValueError):
            raise MaintError("INVALID", f"{k} must be a number.") from None
    save_prefs(a.project.id, cost_rates={**(get_prefs(a.project.id).cost_rates or {}), **clean})
    log_activity(a.project.id, "settings", "Hosting cost rates updated", a.actor)
    return clean


def add_bill(a, provider: str, month: str, amount_usd: float, note: str = "") -> dict:
    """Record a hosting / cloud invoice (billed cost, entered by a person)."""
    import re as _re
    from uuid import uuid4

    from app.maintenance.usage import get_prefs, save_prefs

    a.need("change_policies")
    if not _re.fullmatch(r"20\d\d-(0[1-9]|1[0-2])", month or ""):
        raise MaintError("INVALID", "Month must look like 2026-10.")
    provider = (provider or "").strip()[:60]
    if not provider:
        raise MaintError("INVALID", "Name the provider (e.g. AWS, Vercel, DigitalOcean).")
    cur = dict(get_prefs(a.project.id).cost_rates or {})
    bills = list(cur.get("bills") or [])
    if len(bills) >= 200:
        raise MaintError("LIMIT", "Too many bills recorded — remove old ones first.")
    bills.append({"id": uuid4().hex[:12], "provider": provider, "month": month, "amount_usd": round(max(0.0, float(amount_usd)), 2), "note": (note or "")[:200], "by": a.actor, "at": iso(utcnow())})
    cur["bills"] = bills
    save_prefs(a.project.id, cost_rates=cur)
    log_activity(a.project.id, "settings", f"Hosting bill recorded: {provider} {month} ${amount_usd:.2f}", a.actor)
    return infrastructure(a.project)


def remove_bill(a, bill_id: str) -> dict:
    from app.maintenance.usage import get_prefs, save_prefs

    a.need("change_policies")
    cur = dict(get_prefs(a.project.id).cost_rates or {})
    cur["bills"] = [b for b in cur.get("bills") or [] if b.get("id") != bill_id]
    save_prefs(a.project.id, cost_rates=cur)
    return infrastructure(a.project)


# ── reports ──────────────────────────────────────────────────────────────────
def report(project: MaintProject, period: str = "week") -> dict:
    from app.maintenance.usage import _sum

    span = timedelta(days=7 if period == "week" else 1)
    end = utcnow()
    start = end - span

    def aware(dt):
        return dt.replace(tzinfo=end.tzinfo) if dt is not None and dt.tzinfo is None else dt

    with session() as s:
        comps = {c.id: c for c in s.exec(select(MaintComponent).where(MaintComponent.project_id == project.id)).all()}
        up_ids = [cid for cid, c in comps.items() if c.kind == "uptime"]
        checks = s.exec(select(MaintCheck).where(MaintCheck.component_id.in_(up_ids or [""]), MaintCheck.checked_at >= start)).all()  # type: ignore[attr-defined]
        incs = s.exec(select(MaintIncident).where(MaintIncident.project_id == project.id)).all()
        repairs = s.exec(select(MaintRepair).where(MaintRepair.project_id == project.id, MaintRepair.created_at >= start)).all()
        usage_rows = s.exec(select(MaintUsage).where(MaintUsage.project_id == project.id, MaintUsage.minute >= start)).all()
        sent = s.exec(select(MaintNotice).where(MaintNotice.project_id == project.id, MaintNotice.at >= start, MaintNotice.channel != "in_app")).all()
    opened = [i for i in incs if aware(i.first_seen) >= start]
    resolved = [i for i in incs if i.resolved_at and aware(i.resolved_at) >= start]
    mttr = [(aware(i.resolved_at) - aware(i.first_seen)).total_seconds() / 60 for i in resolved]
    open_now = [i for i in incs if i.status != "resolved"]
    lat = sorted(c.latency_ms for c in checks if c.latency_ms)
    u = _sum(usage_rows)
    deployments = []
    if project.source == "deployer" and project.site_project_id:
        try:
            from app.sitehost import engine as site

            deployments = [d for d in site.list_deployments(project.owner_uid, project.site_project_id, None, 50) if d.get("created_at") and d["created_at"] >= iso(start)]
        except Exception:  # noqa: BLE001
            deployments = []
    data = {
        "project": {"id": project.id, "name": project.name, "url": project.url}, "period": period, "from": iso(start), "to": iso(end),
        "availability": {"uptime_pct": round(100 * sum(c.ok for c in checks) / len(checks), 2) if checks else None, "checks": len(checks),
                         "avg_ms": int(sum(lat) / len(lat)) if lat else None, "p95_ms": lat[int(len(lat) * 0.95) - 1] if len(lat) >= 2 else None},
        "incidents": {"opened": len(opened), "resolved": len(resolved), "open_now": len(open_now), "critical": sum(i.severity == "critical" for i in opened),
                      "mttr_min": round(sum(mttr) / len(mttr), 1) if mttr else None,
                      "top": [{"title": i.title, "severity": i.severity, "status": i.status, "occurrences": i.occurrences} for i in sorted(opened, key=lambda i: (-["info", "warning", "critical"].index(i.severity), -i.occurrences))[:5]]},
        "repairs": {"proposed": len(repairs), "succeeded": sum(r.status == "succeeded" for r in repairs), "failed": sum(r.status == "failed" for r in repairs)},
        "api": {"requests": u["requests"], "error_rate_pct": u["error_rate_pct"], "rate_limited": u["rate_limited"], "p95_ms": u["p95_ms"],
                "spend_reported": u["cost_reported"], "spend_estimated": u["cost_estimated"], "tokens": u["input_tokens"] + u["output_tokens"]} if u["requests"] else None,
        "releases": {"total": len(deployments), "failed": sum(d["status"] == "FAILED" for d in deployments)} if deployments else None,
        "notifications": {"sent": sum(n.status == "sent" for n in sent), "failed": sum(n.status == "failed" for n in sent)},
    }
    data["text"] = render(data)
    return data


def render(d: dict) -> str:
    a, inc = d["availability"], d["incidents"]
    lines = [f"{d['project']['name']} — {'weekly' if d['period'] == 'week' else 'daily'} health report", f"{d['from'][:10]} → {d['to'][:10]}", ""]
    lines.append(f"Availability: {a['uptime_pct'] if a['uptime_pct'] is not None else '—'}% over {a['checks']} checks · avg {a['avg_ms'] or '—'} ms · p95 {a['p95_ms'] or '—'} ms")
    lines.append(f"Incidents: {inc['opened']} opened ({inc['critical']} critical), {inc['resolved']} resolved, {inc['open_now']} still open · mean time to resolve {inc['mttr_min'] if inc['mttr_min'] is not None else '—'} min")
    for t in inc["top"]:
        lines.append(f"  • [{t['severity']}] {t['title']} — {t['status']}, {t['occurrences']}×")
    r = d["repairs"]
    lines.append(f"Repairs: {r['proposed']} proposed, {r['succeeded']} verified fixed, {r['failed']} failed")
    if d["api"]:
        api = d["api"]
        lines.append(f"API usage: {api['requests']} calls · errors {api['error_rate_pct'] or 0}% · 429s {api['rate_limited']} · p95 {api['p95_ms'] or '—'} ms · spend ${api['spend_reported']:.2f} reported + ${api['spend_estimated']:.2f} estimated")
    if d["releases"]:
        lines.append(f"Releases: {d['releases']['total']} ({d['releases']['failed']} failed)")
    lines.append(f"Notifications: {d['notifications']['sent']} delivered, {d['notifications']['failed']} failed")
    return "\n".join(lines)


def set_report_prefs(a, weekly: bool) -> dict:
    from app.maintenance.usage import get_prefs, save_prefs

    a.need("change_policies")
    cur = dict(get_prefs(a.project.id).reports or {})
    cur["weekly"] = bool(weekly)
    save_prefs(a.project.id, reports=cur)
    log_activity(a.project.id, "settings", f"Weekly report {'on' if weekly else 'off'}", a.actor)
    return cur


def send_weekly_digests() -> int:
    """Housekeeping: projects with the weekly digest on get one every 7 days."""
    from app.maintenance import notify
    from app.maintenance.models import MaintPrefs
    from app.maintenance.usage import save_prefs

    now = utcnow()
    n = 0
    with session() as s:
        rows = [MaintPrefs.model_validate(p.model_dump()) for p in s.exec(select(MaintPrefs)).all() if (p.reports or {}).get("weekly")]
    for p in rows:
        last = (p.reports or {}).get("last_sent")
        if last:
            from datetime import datetime

            if now - datetime.fromisoformat(last.replace("Z", "+00:00")) < timedelta(days=7):
                continue
        with session() as s:
            project = s.get(MaintProject, p.project_id)
            project = MaintProject.model_validate(project.model_dump()) if project else None
        if not project:
            continue
        rep = report(project, "week")
        notify.deliver(project, None, "report", f"Weekly report: {project.name}", rep["text"], "info")
        save_prefs(project.id, reports={**(p.reports or {}), "last_sent": iso(now)})
        log_activity(project.id, "report", "Weekly health report sent", "system")
        n += 1
    return n


def integrations(project: MaintProject) -> list:
    """What's connected for this project — read from real configuration, nothing assumed."""
    from app.maintenance.models import MaintChannel

    with session() as s:
        comps = s.exec(select(MaintComponent).where(MaintComponent.project_id == project.id)).all()
        channels = s.exec(select(MaintChannel).where(MaintChannel.project_id == project.id)).all()
    kinds = {c.kind: c for c in comps}
    git = None
    if project.source == "deployer" and project.site_project_id:
        try:
            from app.sitehost import gitdeploy

            git = gitdeploy.get_link(project.owner_uid, project.site_project_id)
        except Exception:  # noqa: BLE001
            git = None
    commerce = kinds.get("commerce")
    usage = kinds.get("api_usage")
    from app.maintenance.service import _secrets
    from app.maintenance.usage import get_prefs

    out = [
        {"key": "deployer", "name": "Deployer.io", "connected": project.source == "deployer", "detail": "Releases, rollback and hosting metrics" if project.source == "deployer" else "Only for apps deployed with Deployer.io", "manage": "/deployer"},
        {"key": "github", "name": "GitHub", "connected": bool(git), "detail": f"{git['repo']} · {git['production_branch']}" if git else "Connect a repository in Deployer.io (project → Git)", "manage": "/deployer"},
        {"key": "store", "name": "Store (Shopify / WooCommerce / API)", "connected": bool(commerce), "detail": (commerce.config or {}).get("platform", "").replace("_", " ") if commerce else "Add the E-commerce component", "manage": "components"},
        {"key": "ai", "name": "AI provider usage (OpenRouter)", "connected": bool(usage and _secrets(usage).get("openrouter_key")), "detail": "Confirmed credit usage & limit" if usage and _secrets(usage).get("openrouter_key") else "Add your key to the API usage component", "manage": "components"},
        {"key": "usage_events", "name": "Application usage events", "connected": bool(usage), "detail": "POST /maintenance/usage/<key> from your services" if usage else "Add the API usage component", "manage": "usage"},
        {"key": "browser", "name": "Browser snippet", "connected": "frontend" in kinds, "detail": "JS errors & Web Vitals" if "frontend" in kinds else "Add Frontend monitoring", "manage": "components"},
        {"key": "openai_billing", "name": "OpenAI billing (Costs API)", "connected": bool(usage and _secrets(usage).get("openai_admin_key")), "detail": "Billed cost, confirmed by OpenAI" if usage and _secrets(usage).get("openai_admin_key") else "Add an OpenAI admin key to the API usage component", "manage": "components"},
        {"key": "anthropic_billing", "name": "Anthropic billing (cost report)", "connected": bool(usage and _secrets(usage).get("anthropic_admin_key")), "detail": "Billed cost, confirmed by Anthropic" if usage and _secrets(usage).get("anthropic_admin_key") else "Add an Anthropic admin key to the API usage component", "manage": "components"},
        {"key": "database", "name": "Database health reports", "connected": "database" in kinds, "detail": ("pull: " if (kinds["database"].config or {}).get("mode") == "pull" else "push: ") + "latency, pool, replication, storage" if "database" in kinds else "Add Database monitoring", "manage": "components"},
        {"key": "servers", "name": "Server metrics", "connected": "infrastructure" in kinds, "detail": "CPU, memory, disk, load, queues" if "infrastructure" in kinds else "Add Infrastructure metrics", "manage": "components"},
        {"key": "osv", "name": "OSV.dev vulnerability database", "connected": "dependencies" in kinds, "detail": "Daily dependency scan" if "dependencies" in kinds else "Add Dependency vulnerabilities", "manage": "components"},
        {"key": "bills", "name": "Hosting bills", "connected": bool((get_prefs(project.id).cost_rates or {}).get("bills")), "detail": "Invoices you record, per provider and month", "manage": "infra"},
    ]
    for kind, label in (("email", "Email"), ("slack", "Slack"), ("teams", "Microsoft Teams"), ("webhook", "Webhook")):
        n = sum(1 for c in channels if c.kind == kind)
        out.append({"key": kind, "name": label, "connected": bool(n), "detail": f"{n} channel{'s' if n != 1 else ''}" if n else "Not set up", "manage": "notifications"})
    return out


_ = (Optional, MaintError)
