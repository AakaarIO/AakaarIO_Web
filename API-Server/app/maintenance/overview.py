# app/maintenance/overview.py
#
# Dashboard numbers — computed from stored checks and incidents only. A project
# with no components, or whose components haven't produced a result yet, is
# "not_connected", never "healthy".

from __future__ import annotations

from datetime import timedelta

from sqlmodel import select

from app.maintenance.incidents import OPEN_STATES
from app.maintenance.models import MaintCheck, MaintComponent, MaintIncident, MaintProject, MaintRepair, iso, utcnow
from app.maintenance.service import Access, activity, session, verification_instructions

RANGES = {"1h": timedelta(hours=1), "24h": timedelta(hours=24), "7d": timedelta(days=7), "30d": timedelta(days=30)}


def _aware(dt):
    return dt.replace(tzinfo=utcnow().tzinfo) if dt is not None and dt.tzinfo is None else dt


def health(project: MaintProject, comps: list, open_incs: list) -> str:
    now = utcnow()
    if project.paused_until and _aware(project.paused_until) > now:
        return "paused"
    active = [c for c in comps if c.enabled]
    if not active or not any(c.last_checked_at for c in active):
        return "not_connected"
    if any(i.severity == "critical" for i in open_incs):
        return "critical"
    if open_incs or any(c.status in ("failing", "error") for c in active):
        return "warning"
    fresh = [c for c in active if c.last_checked_at and now - _aware(c.last_checked_at) <= timedelta(seconds=c.interval_s * 3)]
    return "healthy" if fresh else "not_connected"


def project_overview(a: Access, rng: str = "24h") -> dict:
    p = a.project
    since = utcnow() - RANGES.get(rng, RANGES["24h"])
    with session() as s:
        comps = s.exec(select(MaintComponent).where(MaintComponent.project_id == p.id)).all()
        incs = s.exec(select(MaintIncident).where(MaintIncident.project_id == p.id)).all()
        open_incs = [i for i in incs if i.status in OPEN_STATES]
        avail_ids = [c.id for c in comps if c.kind in ("uptime", "api")]
        checks = s.exec(select(MaintCheck).where(MaintCheck.component_id.in_(avail_ids or [""]), MaintCheck.checked_at >= since).order_by(MaintCheck.checked_at)).all()  # type: ignore[attr-defined]
        uptime_ids = {c.id for c in comps if c.kind == "uptime"}
        pending = s.exec(select(MaintRepair).where(MaintRepair.project_id == p.id, MaintRepair.status == "proposed", MaintRepair.requires_approval == True)).all()  # noqa: E712
        all_pending = s.exec(select(MaintRepair).where(MaintRepair.project_id == p.id, MaintRepair.status.in_(["proposed", "approved", "executing", "verifying"]))).all()  # type: ignore[attr-defined]
    up = [c for c in checks if c.component_id in uptime_ids]
    lat = sorted(c.latency_ms for c in up if c.latency_ms)
    series = []
    if up:  # up to 48 buckets for the chart
        span = max(1.0, (utcnow() - since).total_seconds())
        buckets: dict[int, list] = {}
        for c in up:
            b = int(((_aware(c.checked_at) - since).total_seconds() / span) * 48)
            buckets.setdefault(min(b, 47), []).append(c)
        for b in sorted(buckets):
            cs = buckets[b]
            ms = [c.latency_ms for c in cs if c.latency_ms]
            series.append({"at": iso(_aware(cs[-1].checked_at)), "ok": sum(c.ok for c in cs) / len(cs), "ms": int(sum(ms) / len(ms)) if ms else None})
    commerce = [i for i in open_incs if i.category == "commerce"]
    deployments = []
    if p.source == "deployer" and p.site_project_id:
        try:
            from app.sitehost import engine as site

            deployments = [{"id": d["id"], "env": d["env"], "status": d["status"], "commit": d.get("commit"), "created_at": d.get("created_at"), "live_at": d.get("live_at"),
                            "incidents_after": sum(1 for i in incs if i.related_deployment == d["id"])} for d in site.list_deployments(p.owner_uid, p.site_project_id, None, 8)]
        except Exception:  # noqa: BLE001
            deployments = []
    onboarding = [
        {"key": "url", "label": "Website address added", "done": bool(p.url)},
        {"key": "verified", "label": "Ownership verified" + (" (deployed with Deployer.io)" if p.source == "deployer" else ""), "done": p.verified},
        {"key": "component", "label": "A monitoring component added", "done": bool(comps)},
        {"key": "first_check", "label": "First check completed", "done": any(c.last_checked_at for c in comps)},
        {"key": "channel", "label": "Notifications beyond in-app (email, Slack or webhook)", "done": _has_channel(p.id)},
        {"key": "team", "label": "Another admin who can approve repairs", "done": _admins(p.id) > 1},
    ]
    return {
        "project": {"id": p.id, "name": p.name, "url": p.url, "environment": p.environment, "project_type": p.project_type, "source": p.source, "verified": p.verified},
        "role": a.role, "range": rng, "health": health(p, comps, open_incs),
        "uptime_pct": round(100 * sum(c.ok for c in up) / len(up), 2) if up else None,
        "avg_ms": int(sum(lat) / len(lat)) if lat else None, "p95_ms": lat[int(len(lat) * 0.95) - 1] if len(lat) >= 2 else (lat[0] if lat else None),
        "error_rate_pct": round(100 * sum(not c.ok for c in checks) / len(checks), 2) if checks else None, "checks_in_range": len(checks),
        "series": series,
        "incidents": {"open": len(open_incs), "critical": sum(i.severity == "critical" for i in open_incs), "warning": sum(i.severity == "warning" for i in open_incs)},
        "components": {"total": len(comps), "passing": sum(c.status == "passing" for c in comps), "failing": sum(c.status == "failing" for c in comps),
                       "pending": sum(c.status == "pending" for c in comps), "paused": sum(c.status == "paused" or not c.enabled for c in comps), "error": sum(c.status == "error" for c in comps)},
        "approvals_pending": len(pending), "repairs_pending": len(all_pending),
        "commerce_alerts": [{"id": i.id, "title": i.title, "severity": i.severity, "first_seen": iso(i.first_seen)} for i in commerce],
        "recent_incidents": [{"id": i.id, "title": i.title, "severity": i.severity, "status": i.status, "first_seen": iso(i.first_seen)} for i in sorted(incs, key=lambda i: _aware(i.last_seen), reverse=True)[:6]],
        "deployments": deployments, "activity": activity(a, 12), "onboarding": onboarding,
        "verification": verification_instructions(p) if p.source == "external" else None,
        "paused_until": iso(p.paused_until),
    }


def _has_channel(project_id: str) -> bool:
    from app.maintenance.models import MaintChannel

    with session() as s:
        return s.exec(select(MaintChannel.id).where(MaintChannel.project_id == project_id, MaintChannel.enabled == True)).first() is not None  # noqa: E712


def _admins(project_id: str) -> int:
    from app.maintenance.models import MaintMember

    with session() as s:
        return sum(1 for m in s.exec(select(MaintMember).where(MaintMember.project_id == project_id)).all() if m.role in ("admin", "owner"))


def portfolio(user: dict) -> list[dict]:
    """Every project the user can see, with its health — the dashboard's project list."""
    from app.maintenance.service import list_projects

    out = []
    for pr in list_projects(user):
        if pr.get("invitation"):  # not accepted yet: name and role only, no health
            out.append(pr)
            continue
        with session() as s:
            p = s.get(MaintProject, pr["id"])
            comps = s.exec(select(MaintComponent).where(MaintComponent.project_id == p.id)).all()
            incs = s.exec(select(MaintIncident).where(MaintIncident.project_id == p.id, MaintIncident.status.in_(OPEN_STATES))).all()  # type: ignore[attr-defined]
            approvals = s.exec(select(MaintRepair.id).where(MaintRepair.project_id == p.id, MaintRepair.status == "proposed", MaintRepair.requires_approval == True)).all()  # noqa: E712
            out.append({**pr, "health": health(p, comps, incs), "open_incidents": len(incs), "critical": sum(i.severity == "critical" for i in incs), "approvals_pending": len(approvals),
                        "components": len(comps), "active": any(c.enabled for c in comps)})
    return out
