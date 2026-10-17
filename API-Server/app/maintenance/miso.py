# app/maintenance/miso.py
#
# Remy — the Maintenance Specialist. Diagnoses, recommends and guides; never
# changes code, deployments or production. Everything here runs through
# crew_tools.toolbox("miso"), which only holds read-only monitoring tools.
#
#   build_handoff(project, incident)  structured findings for Bolt: ids,
#       summary / severity / impact, timestamps, affected components, evidence
#       references, confirmed facts, likely causes, unknowns, the recommended
#       action, suggested tests and measurable success criteria
#   send_to_bolt(access, incident_id)  validate the handoff, open (or return)
#       the task, explain it to the user, and hand it to Bolt
#   health_gate(task_id)  after Bolt's change is live: re-run the monitoring
#       checks (read-only) and decide recovered / still failing. Still failing
#       after the window → a follow-up handoff to Bolt with the new evidence.

from __future__ import annotations

import os
from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field
from sqlmodel import select

from app.maintenance import crew_tools, tasks
from app.maintenance.models import MaintComponent, MaintProject, iso, utcnow
from app.maintenance.service import MaintError, session

HEALTH_ATTEMPTS = 3


class Evidence(BaseModel):
    type: str  # check | release | event | signal
    ref: str
    summary: str = ""


class SuggestedTest(BaseModel):
    method: str = "GET"
    path: str
    expect: str = "status < 400"
    expect_text: Optional[str] = None


class Handoff(BaseModel):
    """What Remy sends Bolt. Facts, likely causes and unknowns are kept apart."""

    project_id: str
    environment: str
    incident_id: str
    correlation_id: str
    summary: str = Field(min_length=3)
    severity: str
    impact: str = ""
    first_seen: Optional[str] = None
    last_seen: Optional[str] = None
    affected_components: list[dict] = []
    evidence: list[Evidence] = []
    facts: list[str] = []
    likely_causes: list[dict] = []
    unknowns: list[str] = []
    recommended_action: str
    suggested_tests: list[SuggestedTest] = []
    success_criteria: list[str] = Field(min_length=1)
    issue_key: str = ""
    created_by: str = "miso"
    created_at: str = ""


def _tests_from(incident: dict, comp: Optional[MaintComponent], checks: list) -> list[dict]:
    """Measurable tests from what actually failed (routes / endpoints / pages)."""
    key = incident.get("issue_key", "")
    tests = []
    for c in checks[:1]:
        for r in (c.get("evidence") or {}).get("routes") or []:
            if not r.get("status") or r["status"] >= 400:
                tests.append({"method": "GET", "path": r["route"], "expect": "status < 400"})
        for e in (c.get("evidence") or {}).get("endpoints") or []:
            if not e.get("status") or e["status"] >= 400:
                from urllib.parse import urlsplit

                tests.append({"method": e.get("method", "GET"), "path": urlsplit(e["url"]).path or "/", "expect": "status < 400"})
    if key.startswith("uptime:") and key.endswith(":content") and comp and (comp.config or {}).get("keyword"):
        tests.append({"method": "GET", "path": key.split(":")[1], "expect": "status < 400", "expect_text": comp.config["keyword"]})
    if key.startswith("content:"):
        tests.append({"method": "GET", "path": key.split(":")[1], "expect": "status < 400"})
    if not tests and str(incident.get("affected", "")).startswith("/"):
        tests.append({"method": "GET", "path": incident["affected"], "expect": "status < 400"})
    seen, out = set(), []
    for t in tests:
        k = (t["method"], t["path"], t.get("expect_text"))
        if k not in seen:
            seen.add(k)
            out.append(t)
    return out[:10]


def build_handoff(project: MaintProject, incident_id: str) -> dict:
    tools = crew_tools.toolbox("miso", project.id)
    inc = tools.read_incident(project.id, incident_id)
    issue_key = ""
    with session() as s:
        from app.maintenance.models import MaintIncident

        row = s.get(MaintIncident, incident_id)
        issue_key = row.dedupe_key.split(":", 2)[2] if row and row.dedupe_key.count(":") >= 2 else ""
        comp = s.get(MaintComponent, inc["component_id"]) if inc.get("component_id") else None
        comp = MaintComponent.model_validate(comp.model_dump()) if comp else None
    inc["issue_key"] = issue_key
    checks = tools.read_checks(comp.id, 5) if comp else []
    d = inc.get("diagnosis") or {}
    evidence = [{"type": "check", "ref": c["id"] if isinstance(c["id"], str) else str(c["id"]), "summary": f"{'ok' if c['ok'] else 'failed'} · {c['summary']} · {c['checked_at']}"} for c in checks[:3]]
    if inc.get("related_deployment"):
        evidence.append({"type": "release", "ref": inc["related_deployment"], "summary": "Release that went live shortly before the incident started"})
    for e in (inc.get("events") or [])[-3:]:
        evidence.append({"type": "event", "ref": e["at"], "summary": e["text"][:200]})
    tests = _tests_from(inc, comp, checks)
    criteria = [f"{t['method']} {t['path']} answers with {t['expect']}" + (f" and contains “{t['expect_text']}”" if t.get("expect_text") else "") for t in tests]
    criteria.append(f"Remy's “{comp.name if comp else 'monitoring'}” check no longer reports: {inc['title']}")
    causes = d.get("hypotheses") or []
    h = Handoff(
        project_id=project.id, environment=project.environment, incident_id=incident_id, correlation_id=f"inc:{incident_id}",
        summary=inc["title"], severity=inc["severity"], impact=inc.get("impact") or "", first_seen=inc.get("first_seen"), last_seen=inc.get("last_seen"),
        affected_components=[{"id": comp.id, "kind": comp.kind, "name": comp.name}] if comp else [],
        evidence=evidence, facts=(d.get("facts") or [inc["title"]])[:12], likely_causes=causes[:4], unknowns=(d.get("needs") or [])[:6],
        recommended_action=(d.get("next_steps") or ["Investigate and fix the failing behaviour."])[0], suggested_tests=tests, success_criteria=criteria,
        issue_key=issue_key, created_at=iso(utcnow()),
    )
    return h.model_dump()


def send_to_bolt(a, incident_id: str) -> dict:
    """The user asks Remy to hand an incident to Bolt (developer or higher)."""
    a.need("propose_repair")
    existing = tasks.open_for_incident(incident_id)
    if existing:
        return tasks.detail(a.project.id, existing.id)
    handoff = build_handoff(a.project, incident_id)
    Handoff.model_validate(handoff)  # never send an invalid handoff
    key = f"incident:{incident_id}:{handoff['last_seen'] or ''}"
    task, created = tasks.create(a.project.id, title=f"Fix: {handoff['summary']}", handoff=handoff, incident_id=incident_id, idempotency_key=key, created_by=a.actor)
    if created:
        cause = handoff["likely_causes"][0] if handoff["likely_causes"] else None
        text = f"I looked into “{handoff['summary']}” ({handoff['severity']})."
        if handoff["impact"]:
            text += f" Impact: {handoff['impact']}"
        text += f" Most likely: {cause['cause']} ({cause['confidence']} confidence)." if cause else " I don't have a confident cause yet."
        if handoff["unknowns"]:
            text += f" Still unknown: {handoff['unknowns'][0]}"
        text += " This needs a change to the app, so I've sent my findings to Bolt — he'll check them himself and propose an approach before anything changes. I don't change code or production."
        tasks.say(task, "miso", "finding", text, "handoff", {"handoff": True})
        from app.maintenance import bolt

        tasks.run_step(bolt.resume, task.id)
    return tasks.detail(a.project.id, task.id)


# ── the operational health gate ─────────────────────────────────────────────
def start_health_gate(task_id: str) -> None:
    t = tasks.get(task_id)
    comps = [c["id"] for c in (t.handoff.get("affected_components") or [])]
    tasks.update(task_id, health_gate={"status": "pending", "started_at": iso(utcnow()), "component_ids": comps, "runs": []})
    health_gate(task_id)


def health_gate(task_id: str) -> dict:
    """Read-only: run the affected monitoring checks and judge the live app."""
    t = tasks.get(task_id)
    gate = dict(t.health_gate or {})
    if gate.get("status") != "pending":
        return gate
    tools = crew_tools.toolbox("miso", t.project_id)
    if t.handoff.get("kind") == "seo":
        return _seo_health_gate(t, gate, tools)
    key = t.handoff.get("issue_key", "")
    comps = gate.get("component_ids") or []
    if not comps:
        gate.update(status="unknown", detail="No monitoring component covers this issue — I can't confirm recovery from telemetry.", finished_at=iso(utcnow()))
        tasks.update(task_id, health_gate=gate)
        tasks.say(t, "miso", "health", gate["detail"], "health-unknown", notify_event="task", severity="warning")
        return gate
    results = tools.run_health_checks(comps)
    still = [cid for cid, r in results.items() if any(f.get("key") == key for f in (r or {}).get("findings") or [])] if key else [cid for cid, r in results.items() if not (r or {}).get("ok")]
    runs = [*(gate.get("runs") or []), {"at": iso(utcnow()), "ok": not still, "summaries": [(r or {}).get("summary") for r in results.values()]}]
    gate["runs"] = runs[-10:]
    if not still:
        gate.update(status="recovered", finished_at=iso(utcnow()), detail="The original issue no longer shows in live monitoring.")
        tasks.update(task_id, health_gate=gate)
        tasks.say(t, "miso", "health", f"Good news: after Bolt's change went live, “{t.handoff.get('summary')}” no longer shows up in monitoring ({'; '.join(s for s in runs[-1]['summaries'] if s)}). I'll keep watching.",
                  "health-recovered", notify_event="task")
        return gate
    window = float(os.getenv("MAINT_HEALTH_GATE_MIN") or 15)
    started = datetime.fromisoformat(gate["started_at"].replace("Z", "+00:00"))
    if len(runs) < HEALTH_ATTEMPTS and (utcnow() - started).total_seconds() < window * 60:
        tasks.update(task_id, health_gate=gate)
        return gate
    gate.update(status="still_failing", finished_at=iso(utcnow()), detail="The original issue still shows in live monitoring after the change.")
    tasks.update(task_id, health_gate=gate)
    _follow_up(t)
    return gate


def _seo_health_gate(t, gate: dict, tools) -> dict:
    """After an SEO fix is live: re-run the rule on the live page. Gone → verified (and the finding resolved)."""
    from app.maintenance import bolt, seo

    info = t.handoff.get("seo") or {}
    with session() as s:
        project = MaintProject.model_validate(s.get(MaintProject, t.project_id).model_dump())
    found = tools.seo_check(project.url, info.get("path") or "/", bool(info.get("cross_page")))
    still = bolt.seo_present(found, info.get("rule", ""), info.get("path") or "")
    runs = [*(gate.get("runs") or []), {"at": iso(utcnow()), "ok": not still, "summaries": [f"{info.get('rule')}: {'still reported' if still else 'not reported'}"]}]
    gate["runs"] = runs[-10:]
    if not still:
        gate.update(status="recovered", finished_at=iso(utcnow()), detail=f"“{info.get('rule')}” no longer shows on the live page.")
        tasks.update(t.id, health_gate=gate)
        seo.mark_verified(t.project_id, info.get("finding_id"), t.id)
        tasks.say(t, "miso", "health", f"Verified: after Bolt's change went live, the SEO check “{info.get('rule')}” no longer reports {info.get('path') or 'the site'}. I've marked the issue resolved. "
                  "This confirms the technical fix — it doesn't promise any ranking change.", "health-recovered", notify_event="task")
        return gate
    window = float(os.getenv("MAINT_HEALTH_GATE_MIN") or 15)
    started = datetime.fromisoformat(gate["started_at"].replace("Z", "+00:00"))
    if len(runs) < HEALTH_ATTEMPTS and (utcnow() - started).total_seconds() < window * 60:
        tasks.update(t.id, health_gate=gate)
        return gate
    gate.update(status="still_failing", finished_at=iso(utcnow()), detail=f"“{info.get('rule')}” still shows on the live page after the change.")
    tasks.update(t.id, health_gate=gate)
    _follow_up(t)
    return gate


def _follow_up(t) -> None:
    """The fix passed Bolt's checks but the live issue persists: new evidence → Bolt."""
    with session() as s:
        project = MaintProject.model_validate(s.get(MaintProject, t.project_id).model_dump())
    try:
        handoff = build_handoff(project, t.incident_id) if t.incident_id else dict(t.handoff)
    except MaintError:
        handoff = dict(t.handoff)
    handoff["facts"] = [f"Follow-up: Bolt's change (task {t.id[:8]}) passed its quality gate and went live, but the issue still shows in monitoring.", *handoff.get("facts", [])][:12]
    task, created = tasks.create(t.project_id, title=f"Follow-up: {handoff['summary']}", handoff=handoff, incident_id=t.incident_id,
                                 idempotency_key=f"followup:{t.id}", created_by="miso", parent_task_id=t.id)
    tasks.say(t, "miso", "health", f"The change is live, but “{t.handoff.get('summary')}” still shows in monitoring. I've sent the new evidence to Bolt as a follow-up task — I won't change anything myself.",
              "health-still-failing", {"follow_up_task_id": task.id}, notify_event="task", severity="warning")
    if created:
        tasks.say(task, "miso", "finding", f"Follow-up to task {t.id[:8]}: the issue persisted after the previous change. New evidence is attached.", "handoff", {"handoff": True, "parent": t.id})
        from app.maintenance import bolt

        tasks.run_step(bolt.resume, task.id)


def components_for(project_id: str, kinds: Optional[set] = None) -> list[str]:
    with session() as s:
        q = select(MaintComponent).where(MaintComponent.project_id == project_id)
        return [c.id for c in s.exec(q).all() if not kinds or c.kind in kinds]
