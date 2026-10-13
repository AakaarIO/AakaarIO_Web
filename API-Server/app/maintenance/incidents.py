# app/maintenance/incidents.py
#
# The incident engine: monitoring signals → deduplicated, correlated incidents.
#
#   open      a finding (warning or worse) present in `fail_threshold`
#             consecutive checks of its component. One incident per
#             project + component + finding key — repeats update it
#             (occurrences, last seen, worse severity), never duplicate it.
#   severity  the finding's severity; outside production capped at warning.
#   correlate a production incident that starts within the component's window
#             after a Deployer.io release is linked to that release (the
#             diagnosis and Fix Center use it: e.g. rollback).
#   recover   the finding absent from `recover_threshold` consecutive checks →
#             resolved (those checks are the verification). One clean check
#             short of that → "verifying".
#   reopen    the same problem again within 24 h of resolving reopens the
#             incident instead of creating a new one.
#
# Every step is written to the incident's timeline; notifications go out on
# open / reopen / worse severity / resolution (notify.py deduplicates).

from __future__ import annotations

import logging
from datetime import timedelta
from typing import Optional

from sqlmodel import select

from app.maintenance import components as reg
from app.maintenance.models import MaintCheck, MaintComponent, MaintEvent, MaintIncident, MaintProject, iso, utcnow
from app.maintenance.service import log_activity, session

log = logging.getLogger("aakaario.maintenance.incidents")

SEV_RANK = {"info": 0, "warning": 1, "critical": 2}
OPEN_STATES = ("open", "investigating", "awaiting_approval", "fix_in_progress", "verifying", "reopened")
IMPACT = {
    "availability": {"critical": "Visitors can't reach this page.", "warning": "Some visitors may see errors or missing content."},
    "api": {"critical": "Requests to this endpoint are failing — features that rely on it are broken.", "warning": "This endpoint isn't behaving as expected."},
    "performance": {"critical": "Pages are very slow; visitors are likely to leave.", "warning": "Slower responses than usual."},
    "security": {"critical": "Browsers will show security warnings or refuse to connect.", "warning": "A security weakness that should be fixed."},
    "frontend": {"critical": "Many visitors hit errors in the browser.", "warning": "Visitors are hitting errors in the browser."},
    "deployment": {"critical": "A release failed.", "warning": "A release failed; the previous version is still live."},
    "commerce": {"critical": "Sales are affected.", "warning": "Store operations need attention."},
}


def _aware(dt):
    return dt.replace(tzinfo=utcnow().tzinfo) if dt is not None and dt.tzinfo is None else dt


def event(s, incident_id: str, kind: str, text: str, actor: str = "system", **data) -> None:
    s.add(MaintEvent(incident_id=incident_id, kind=kind, text=text[:1000], actor=actor, data=data))


def public(i: MaintIncident, events: Optional[list] = None) -> dict:
    return {
        "id": i.id, "project_id": i.project_id, "component_id": i.component_id, "category": i.category, "title": i.title, "severity": i.severity,
        "status": i.status, "environment": i.environment, "impact": i.impact, "affected": i.affected, "detail": i.detail, "occurrences": i.occurrences,
        "first_seen": iso(i.first_seen), "last_seen": iso(i.last_seen), "resolved_at": iso(i.resolved_at), "related_deployment": i.related_deployment,
        "diagnosis": i.diagnosis, "assignee": i.assignee,
        "events": [{"kind": e.kind, "text": e.text, "actor": e.actor, "at": iso(e.at), "data": e.data} for e in events] if events is not None else None,
    }


def _recent_checks(s, component_id: str, n: int) -> list[MaintCheck]:
    return list(s.exec(select(MaintCheck).where(MaintCheck.component_id == component_id).order_by(MaintCheck.checked_at.desc(), MaintCheck.id.desc()).limit(n)).all())  # type: ignore[attr-defined]


def _keys(c: MaintCheck) -> set:
    return {f["key"] for f in (c.findings or []) if f.get("severity") != "info"}


def correlate(project: MaintProject, started) -> Optional[dict]:
    """The Deployer.io release that went live shortly before `started` (production), if any."""
    if project.source != "deployer" or not project.site_project_id:
        return None
    try:
        from app.sitehost import engine as site

        deps = site.list_deployments(project.owner_uid, project.site_project_id, "production", 10)
    except Exception:  # noqa: BLE001
        return None
    window = timedelta(minutes=60)
    with session() as s:
        comp = s.exec(select(MaintComponent).where(MaintComponent.project_id == project.id, MaintComponent.kind == "deployment")).first()
        if comp:
            window = timedelta(minutes=int((comp.config or {}).get("regression_window_min", 60)))
    started = _aware(started)
    for d in deps:
        if not d.get("live_at"):
            continue
        from datetime import datetime

        live = datetime.fromisoformat(d["live_at"].replace("Z", "+00:00"))
        if live <= started and started - live <= window:
            return d
    return None


def process(project: MaintProject, comp: MaintComponent, check: MaintCheck, findings: list) -> list[str]:
    """Update incidents from one check. Returns ids of incidents opened or reopened."""
    from app.maintenance import diagnosis, notify, repair

    defn = reg.REGISTRY.get(comp.kind, {})
    fail_n, recover_n = int(defn.get("fail_threshold", 2)), int(defn.get("recover_threshold", 2))
    opened: list[str] = []
    announce: list[tuple] = []
    now = utcnow()
    with session() as s:
        recent = _recent_checks(s, comp.id, max(fail_n, recover_n))
        current = {f["key"]: f for f in findings if f.get("severity") != "info"}

        # 1. problems present long enough → open / update / reopen
        for key, f in current.items():
            streak = 0
            for c in recent:
                if key in _keys(c):
                    streak += 1
                else:
                    break
            dedupe = f"{project.id}:{comp.id}:{key}"
            existing = s.exec(select(MaintIncident).where(MaintIncident.dedupe_key == dedupe).order_by(MaintIncident.first_seen.desc())).first()  # type: ignore[attr-defined]
            sev = f["severity"] if project.environment == "production" else ("warning" if f["severity"] == "critical" else f["severity"])
            if existing and existing.status in OPEN_STATES:
                existing.last_seen, existing.occurrences = now, existing.occurrences + 1
                existing.title, existing.affected, existing.detail = f["title"], f.get("affected", ""), f.get("detail", "")[:1500]
                if existing.status == "verifying":
                    existing.status = "open"
                    event(s, existing.id, "status", "The problem came back during verification.")
                if SEV_RANK[sev] > SEV_RANK[existing.severity]:
                    event(s, existing.id, "severity", f"Severity raised to {sev}.", sev=sev)
                    existing.severity = sev
                    existing.impact = IMPACT.get(existing.category, {}).get(sev, existing.impact)
                    announce.append(("escalated", existing.id))
                if (existing.diagnosis or {}).get("facts_check_id") != check.id and existing.occurrences % 12 == 0:
                    event(s, existing.id, "observed", f"Still happening ({existing.occurrences} observations). {f['detail'][:200]}")
                s.add(existing)
                continue
            if streak < fail_n:
                continue
            reopen = existing and existing.status == "resolved" and existing.resolved_at and now - _aware(existing.resolved_at) < timedelta(hours=24)
            if reopen:
                inc = existing
                inc.status, inc.resolved_at, inc.last_seen, inc.occurrences = "reopened", None, now, inc.occurrences + 1
                inc.severity, inc.title = sev, f["title"]
                event(s, inc.id, "status", "Reopened — the problem returned within 24 hours of being resolved.")
                announce.append(("reopened", inc.id))
            else:
                first = recent[min(streak, len(recent)) - 1].checked_at if recent else now
                inc = MaintIncident(
                    project_id=project.id, component_id=comp.id, dedupe_key=dedupe, category=f.get("category", defn.get("category", "availability")),
                    title=f["title"], severity=sev, environment=project.environment, affected=f.get("affected", ""), detail=f.get("detail", "")[:1500],
                    impact=IMPACT.get(f.get("category", ""), {}).get(sev, ""), first_seen=first, last_seen=now, occurrences=streak,
                )
                s.add(inc)
                s.flush()
                event(s, inc.id, "detected", f"Detected by {comp.name}: {f['title']}. {f['detail'][:400]}", check_id=check.id, streak=streak)
                announce.append(("opened", inc.id))
            rel = correlate(project, inc.first_seen) if project.environment == "production" else None
            if rel:
                inc.related_deployment = rel["id"]
                event(s, inc.id, "correlation", f"Started after release {(rel.get('commit') or rel['id'])[:12]} went live ({rel['live_at']}).", deployment_id=rel["id"])
            inc.diagnosis = diagnosis.rules(project, comp, inc, f, check, rel)
            try:
                sig = diagnosis.signals(s, project, inc)
                if sig["related_incidents"] or sig["failing_components"] or sig["api_usage"]:
                    inc.diagnosis = diagnosis.with_signals(inc.diagnosis, sig, inc)
                    if sig["related_incidents"]:
                        event(s, inc.id, "correlation", f"Started alongside {len(sig['related_incidents'])} other incident(s): " + "; ".join(r["title"] for r in sig["related_incidents"][:3]))
            except Exception:  # noqa: BLE001 — correlation is extra; never block the incident
                log.exception("signal correlation failed")
            event(s, inc.id, "diagnosis", f"Diagnosis: {inc.diagnosis.get('summary', '')}", engine="rules")
            s.add(inc)
            opened.append(inc.id)

        # 2. problems that went away → verifying / resolved
        open_incs = s.exec(select(MaintIncident).where(MaintIncident.component_id == comp.id, MaintIncident.status.in_(OPEN_STATES))).all()  # type: ignore[attr-defined]
        for inc in open_incs:
            key = inc.dedupe_key.split(":", 2)[2]
            if key in current:
                continue
            clean = 0
            for c in recent:
                if key not in _keys(c):
                    clean += 1
                else:
                    break
            if clean >= recover_n:
                inc.status, inc.resolved_at = "resolved", now
                event(s, inc.id, "verification", f"Recovered — {clean} consecutive check{'s' if clean != 1 else ''} passed.", check_id=check.id)
                announce.append(("resolved", inc.id))
            elif inc.status != "verifying":
                inc.status = "verifying"
                event(s, inc.id, "verification", f"No longer observed — verifying ({clean} of {recover_n} clean checks).")
            s.add(inc)
        s.commit()

    for inc_id in opened:
        repair.propose_for(inc_id)
    for kind, inc_id in announce:
        with session() as s:
            inc = s.get(MaintIncident, inc_id)
            inc = MaintIncident.model_validate(inc.model_dump())
        if kind in ("opened", "reopened"):
            log_activity(project.id, "incident", f"{'Reopened' if kind == 'reopened' else 'New'} {inc.severity} incident: {inc.title}", "system", incident_id=inc.id)
        elif kind == "resolved":
            log_activity(project.id, "incident", f"Resolved: {inc.title}", "system", incident_id=inc.id)
        repair.on_incident_change(inc, kind)
        notify.incident(project, inc, kind)
    return opened


def list_incidents(project_id: str, status: Optional[str] = None, severity: Optional[str] = None, limit: int = 100) -> list[dict]:
    with session() as s:
        q = select(MaintIncident).where(MaintIncident.project_id == project_id)
        if status == "open":
            q = q.where(MaintIncident.status.in_(OPEN_STATES))  # type: ignore[attr-defined]
        elif status:
            q = q.where(MaintIncident.status == status)
        if severity:
            q = q.where(MaintIncident.severity == severity)
        rows = s.exec(q.order_by(MaintIncident.last_seen.desc()).limit(limit)).all()  # type: ignore[attr-defined]
    return [public(i) for i in rows]


def get_incident(project_id: str, incident_id: str) -> dict:
    from app.maintenance.service import MaintError

    with session() as s:
        i = s.get(MaintIncident, incident_id)
        if not i or i.project_id != project_id:
            raise MaintError("NOT_FOUND", "Incident not found.", 404)
        events = s.exec(select(MaintEvent).where(MaintEvent.incident_id == incident_id).order_by(MaintEvent.at, MaintEvent.id)).all()  # type: ignore[arg-type]
        return public(i, list(events))
