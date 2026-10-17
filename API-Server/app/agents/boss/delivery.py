# app/agents/boss/delivery.py
#
# Contracts and reporting around a Boss run:
#
#   AgentHandoff     the validated task contract every specialist receives —
#                    objective, scope, context, dependencies, allowed tools,
#                    deliverables and acceptance criteria (plus Bolt's fixes on
#                    a retry). Stored on the run so every dispatch is auditable.
#   STAGE_CHECKS     which of the quality gate's checks belong to which stage
#                    (backend / frontend / integration; testing sees them all)
#   project_state()  the canonical shared state of a run, assembled from the
#                    run, its stage gates, Maintenance IO and the SEO module —
#                    computed from the sources, never copied, so it can't drift
#   build_report()   the delivery report: what's live, verified, pending or
#                    needs the user — never more than the evidence supports

from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, Field
from sqlmodel import Session, func, select

from app.models.pipeline import AuditEvent, BossRun, EscalationTicket

from . import stages

# Least privilege, per agent (the Deployer is the only path to production;
# Miso and the SEO engine only read).
ALLOWED_TOOLS = {
    "blueprint": ["read:requirement", "write:blueprint"],
    "backend": ["read:blueprint", "write:backend files (src/**, prisma/**, package.json, .env.example)"],
    "frontend": ["read:blueprint", "write:frontend/**"],
    "deployer": ["deploy:preview", "deploy:production (after approval)", "rollback"],
    "maintenance-io": ["read:monitoring", "run:checks"],
    "seo-engine": ["read:public pages"],
}

# quality-gate check key → stage it belongs to
STAGE_CHECKS = {
    "backend": ("backend_structure", "backend_schema", "backend_contract", "backend_scope", "env_files", "typescript_compile"),
    "frontend": ("frontend_component", "frontend_scope", "bundle_preflight", "acceptance"),
    "integration": ("frontend_contract",),
}


class AgentHandoff(BaseModel):
    """What the Boss hands a specialist. Validated before every dispatch."""

    task_id: str = Field(min_length=3)
    project_id: str = Field(min_length=1)
    run_id: str
    agent: str
    objective: str = Field(min_length=3)
    scope: str
    context: dict = Field(default_factory=dict)
    dependencies: list[str] = Field(default_factory=list)
    allowed_tools: list[str] = Field(min_length=1)
    deliverables: list[str] = Field(min_length=1)
    acceptance_criteria: list[str] = Field(min_length=1)
    corrections: Optional[str] = None  # Bolt's required fixes on a retry


def handoff(run: BossRun, agent: str, attempt: int, feedback: Optional[str]) -> dict:
    bp = (run.plan or {}).get("blueprint") or {}
    endpoints = [f"{e['method']} {e['path']}" for e in bp.get("api_endpoints", [])]
    tables = [t.get("entity") or t["name"] for t in bp.get("db_tables", [])]
    if agent == "backend":
        objective = "Implement the API, data model and auth exactly as the approved blueprint's contract says."
        scope, deliverables = "Backend files only — never frontend/**.", ["src/** (Express + TypeScript)", "prisma/schema.prisma", "an AgentResult"]
        criteria = [f"A Prisma model for each of: {', '.join(tables[:10])}", f"All {len(endpoints)} contract endpoints implemented", "No secrets in any file"]
    else:
        objective = "Build the UI described by the approved blueprint, calling only endpoints in its contract."
        scope, deliverables = "frontend/** only.", ["frontend/GeneratedComponent.jsx", "an AgentResult"]
        criteria = ["One self-contained GeneratedComponent", "Calls only contract endpoints", "Covers the main entities", "Passes the Deployer's pre-flight"]
    h = AgentHandoff(task_id=f"{run.id}-{agent}-{attempt}", project_id=run.project_id, run_id=run.id, agent=agent, objective=objective, scope=scope,
                     context={"requirement": run.requirement[:500], "blueprint_version": (run.plan or {}).get("blueprint_version"), "app_name": bp.get("app_name"),
                              "endpoints": endpoints[:40], "tables": tables[:20]},
                     dependencies=["blueprint (approved)"], allowed_tools=ALLOWED_TOOLS[agent], deliverables=deliverables, acceptance_criteria=criteria,
                     corrections=feedback)
    return h.model_dump()


def split_checks(checks: list[dict]) -> dict:
    """The gate's checks, by stage. A shared check (security, agent results) that failed counts
    against the agent it names — and only that one; one that passed counts for both."""
    out = {k: [c for c in checks if c["key"] in keys] for k, keys in STAGE_CHECKS.items()}
    for c in checks:
        if c["key"] not in ("security", "agent_results"):
            continue
        for side in ("backend", "frontend"):
            if c["status"] == "passed" or c.get("responsible") in (side, None):
                out[side].append(c)
            else:
                out[side].append({**c, "status": "passed", "detail": f"Not this agent's files ({c.get('responsible')} is responsible)"})
    return out


# ── the canonical project state ─────────────────────────────────────────────
def _maint(run: BossRun) -> dict:
    """Maintenance IO + SEO, as they are now (read from the source)."""
    out = {"registered": False}
    try:
        from app.maintenance import seo as seo_mod
        from app.maintenance.models import MaintComponent, MaintProject
        from app.maintenance.service import session as maint_session

        with maint_session() as s:
            p = s.exec(select(MaintProject).where(MaintProject.source == "deployer", MaintProject.site_project_id == run.project_id, MaintProject.owner_uid == run.user_id)).first()
            if not p:
                return out
            comps = s.exec(select(MaintComponent).where(MaintComponent.project_id == p.id)).all()
            out = {"registered": True, "project_id": p.id, "url": p.url, "components": [{"kind": c.kind, "name": c.name, "setup": setup_state(c), "status": c.status} for c in comps]}
        ov = seo_mod.overview(out["project_id"])
        out["seo"] = {"enabled": ov["config"]["enabled"], "health": ov["health"], "last_audit": (ov["latest"] or {}).get("status"), "last_audit_id": (ov["latest"] or {}).get("id"),
                      "open": ov["open"], "schedules": [{"frequency": x["frequency"], "next_run_at": x["next_run_at"], "enabled": x["enabled"]} for x in ov["schedules"]],
                      "next_run_at": ov["next_run_at"], "on_deploy": ov["config"]["rules"]["on_deploy"]}
    except Exception as e:  # noqa: BLE001 — state is best-effort; a missing module is reported, not hidden
        out["error"] = type(e).__name__
    return out


def setup_state(c) -> str:
    from app.maintenance.service import setup_state as _setup

    return _setup(c)


def project_state(run: BossRun, maint: Optional[dict] = None) -> dict:
    from app.agents.boss import workflow

    gates = {g["id"]: g for g in stages.snapshot(run.id)}
    maint = maint if maint is not None else _maint(run)
    rel = run.release or {}
    prod = rel.get("production") or {}
    with Session(workflow.engine) as s:
        n_events = s.exec(select(func.count()).select_from(AuditEvent).where(AuditEvent.task_id == run.id)).one()
        tickets = s.exec(select(EscalationTicket).where(EscalationTicket.task_id == run.id)).all()
    checks = (run.gate or {}).get("checks", [])
    blockers = [{"stage": g["id"], "status": g["status"], "why": g["detail"]} for g in gates.values() if g["status"] in ("BLOCKED", "FAILED")]
    blockers += [{"stage": "escalation", "status": "OPEN" if not t.resolved else "RESOLVED", "why": t.reason} for t in tickets if not t.resolved]
    seo = maint.get("seo") or {}
    return {
        "workspace_id": f"user:{run.user_id}",  # personal workspace — AakaarIO has no shared workspaces yet
        "project_id": run.project_id,
        "task_id": run.id,
        "original_prompt": run.requirement,
        "requirements": {"request_type": run.request_type, "app_name": (run.plan or {}).get("app_name"), "options": (run.plan or {}).get("options", {})},
        "acceptance_criteria": (run.plan or {}).get("acceptance_criteria", []),
        "blueprint_version": (run.plan or {}).get("blueprint_version"),
        "implementation_status": {a: (run.tasks.get(a) or {}).get("status", "pending") for a in ("blueprint", "backend", "frontend")},
        "test_results": {"passed": [c["key"] for c in checks if c["status"] == "passed"], "failed": [c["key"] for c in checks if c["status"] == "failed"],
                         "not_run": [c["key"] for c in checks if c["status"] == "not_run"]},
        "quality_gate_status": gates.get("testing", {}).get("status"),
        "stage_gates": {k: v["status"] for k, v in gates.items()},
        "deployment_status": prod.get("status") or ("PREVIEW" if (rel.get("candidate") or {}).get("status") == "LIVE" else "NOT_DEPLOYED"),
        "deployment_version": prod.get("deployment_id"),
        "deployment_url": prod.get("url"),
        "rollback_reference": prod.get("previous"),
        "maintenance_registration_status": "REGISTERED" if maint.get("registered") else "NOT_REGISTERED",
        "seo_configuration_status": ("SCHEDULED" if seo.get("schedules") else "MANUAL") if seo else "NOT_CONFIGURED",
        "seo_last_audit_status": seo.get("last_audit") or "NONE",
        "approval_records": run.approvals or [],
        "blockers": blockers,
        "audit_events": int(n_events or 0),
        "status": run.status,
    }


# ── the delivery report ─────────────────────────────────────────────────────
def build_report(run: BossRun, health: Optional[dict], maint: dict) -> dict:
    bp = (run.plan or {}).get("blueprint") or {}
    gates = {g["id"]: g for g in stages.snapshot(run.id)}
    rel = run.release or {}
    prod = rel.get("production") or {}
    checks = (run.gate or {}).get("checks", [])
    seo = maint.get("seo") or {}
    mandatory_open = [g for g in gates.values() if g["mandatory"] and g["id"] != "delivery" and g["status"] not in stages.DONE]
    optional_bad = [g for g in gates.values() if not g["mandatory"] and g["status"] in ("FAILED", "BLOCKED")]
    healthy = bool(health and health.get("healthy"))
    if mandatory_open or not healthy:
        outcome = "NOT_VERIFIED"
    elif optional_bad or any(c["setup"] in ("degraded", "failed") for c in maint.get("components", [])):
        outcome = "DELIVERED_WITH_ISSUES"
    else:
        outcome = "DELIVERED"
    manual = ["Run the generated backend (TypeScript / Express / Prisma) on a Node host and set DATABASE_URL — this server's Deployer hosts static sites."]
    if seo and not seo.get("schedules"):
        manual.append("Optional: add an SEO schedule in Maintenance IO → SEO if you want recurring audits.")
    return {
        "outcome": outcome,
        "url": prod.get("url"),
        "features": {"app_name": bp.get("app_name"), "entities": [t.get("entity") or t["name"] for t in bp.get("db_tables", [])],
                     "pages": [p.get("name") or p.get("path") for p in bp.get("pages", [])][:30] if isinstance(bp.get("pages"), list) else [],
                     "endpoints": [f"{e['method']} {e['path']}" for e in bp.get("api_endpoints", [])]},
        "backend": {"status": "generated and checked (not hosted here)", "database": "Prisma schema generated; no database was provisioned", "integrations": "none configured"},
        "tests": {"passed": sum(c["status"] == "passed" for c in checks), "failed": sum(c["status"] == "failed" for c in checks),
                  "not_run": [c["label"] for c in checks if c["status"] == "not_run"]},
        "stages": {k: {"status": v["status"], "attempts": v["attempts"], "detail": v["detail"]} for k, v in gates.items()},
        "quality_gate": gates.get("testing", {}).get("status"),
        "deployment": {"status": prod.get("status"), "release": prod.get("deployment_id"), "url": prod.get("url"), "health": health, "rollback_reference": prod.get("previous")},
        "maintenance": {"registered": maint.get("registered", False), "project_id": maint.get("project_id"), "components": maint.get("components", [])},
        "seo": seo or None,
        "pending_approvals": [g["label"] for g in gates.values() if g["status"] == "SUBMITTED_FOR_REVIEW"],
        "manual_steps": manual,
        "attempts": {a: len((run.tasks.get(a) or {}).get("attempts", [])) for a in ("blueprint", "backend", "frontend")},
        "limitations": ["The backend (TypeScript / Prisma) is generated and checked, but this server's Deployer hosts static sites — run the backend on a Node host.",
                        "TypeScript wasn't compiled here (no toolchain); run `tsc --noEmit` in CI.",
                        "SEO findings are recommendations; fixes go through Miso → your approval → Bolt → verification."],
    }
