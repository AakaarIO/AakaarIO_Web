# app/maintenance/crew_tools.py
#
# The tool gate for Maintenance IO's two agents. Role boundaries are enforced
# HERE, in code — not in a prompt:
#
#   Remy  (Maintenance Specialist)  read-only monitoring and diagnosis tools,
#         plus sending a handoff to Bolt and messaging the user. Never code,
#         deployments, rollbacks or any production change.
#   Bolt  (Lead Developer)          reads the release's source, writes a
#         candidate change, deploys it to the PREVIEW environment, runs the
#         quality gate, and — only with an admin's recorded approval —
#         publishes to production or rolls a release back.
#
# Every call goes through call(agent, tool, …): unknown tools and tools the
# agent isn't granted raise ToolForbidden and are written to the audit trail.
# toolbox(agent) returns an object exposing ONLY that agent's tools, so the
# Remy code paths can't even reference a mutating function.

from __future__ import annotations

import logging
from typing import Any, Callable

from app.maintenance.service import MaintError, audit

log = logging.getLogger("aakaario.maintenance.crew")


class ToolForbidden(MaintError):
    def __init__(self, agent: str, tool: str):
        super().__init__("TOOL_FORBIDDEN", f"{agent.capitalize()} isn't allowed to use “{tool}”.", 403)
        self.agent, self.tool = agent, tool


# ── tool implementations ─────────────────────────────────────────────────────
def _read_incident(project_id: str, incident_id: str) -> dict:
    from app.maintenance import incidents

    return incidents.get_incident(project_id, incident_id)


def _read_checks(component_id: str, limit: int = 10) -> list:
    from sqlmodel import select

    from app.maintenance.models import MaintCheck, iso
    from app.maintenance.service import session

    with session() as s:
        rows = s.exec(select(MaintCheck).where(MaintCheck.component_id == component_id).order_by(MaintCheck.checked_at.desc()).limit(limit)).all()  # type: ignore[attr-defined]
    return [{"id": r.id, "ok": r.ok, "summary": r.summary, "status_code": r.status_code, "latency_ms": r.latency_ms,
             "checked_at": iso(r.checked_at), "findings": r.findings, "evidence": r.evidence} for r in rows]


def _run_health_checks(component_ids: list) -> dict:
    """Re-run monitoring checks now. Read-only: the checks only observe (GET probes)."""
    from app.maintenance import scheduler

    return {cid: scheduler.run_component(cid) for cid in component_ids}


def _probe(url: str) -> dict:
    """One read-only GET through the SSRF-safe client."""
    from app.maintenance import netguard

    f = netguard.fetch(url, timeout=15, max_bytes=2 * 1024 * 1024)
    return {"url": url, "status": f.status, "ms": f.ms, "error": f.error, "body": f.body, "ok": f.ok_transport and bool(f.status) and f.status < 400}


def _seo_check(base_url: str, path: str = "/", cross_page: bool = False) -> list:
    """Read-only: run the SEO checks on one page (or a small crawl for cross-page rules)."""
    from app.maintenance import netguard, seo_audit

    cfg = {"start_path": path or "/", "max_pages": 25 if cross_page else 1, "max_depth": 2 if cross_page else 0, "timeout_s": 60, "respect_robots": False}
    r = seo_audit.run(base_url, cfg, netguard.fetch)
    return [{"rule": f["rule"], "url": f["url"], "severity": f["severity"], "title": f["title"]} for f in r["findings"]]


def _read_release_files(owner_uid: str, deployment_id: str) -> dict:
    from app.sitehost import engine as site
    from app.sitehost import sourcefs
    from app.sitehost.runtime import ctx
    from app.sitehost.sites import artifact_dir

    site.get_deployment(owner_uid, deployment_id)  # raises NOT_FOUND unless this owner's release
    root = artifact_dir(ctx, deployment_id)
    return sourcefs.read_tree(root) if root.is_dir() else {}


def _upload(files: dict) -> dict:
    """Deployer.io's upload format: text as-is, anything else base64."""
    import base64

    out = {}
    for p, b in files.items():
        if isinstance(b, (bytes, bytearray)):
            try:
                out[p] = b.decode("utf-8")
            except UnicodeDecodeError:
                out[p] = {"b64": base64.b64encode(b).decode()}
        else:
            out[p] = b
    return out


def _analyze_files(files: dict) -> dict:
    from app.sitehost import engine as site

    return site.analyze(_upload(files))


def _deploy(owner_uid: str, project_id: str, project_name: str, env: str, files: dict, commit: str, idem: str) -> dict:
    from app.sitehost import engine as site

    dep, _ = site.create_deployment(owner_uid, project_id, project_name, env, _upload(files), commit=commit, idempotency_key=idem, actor="Bolt")
    return site.public(dep)


def _deploy_preview(owner_uid, project_id, project_name, files, commit, idem) -> dict:
    return _deploy(owner_uid, project_id, project_name, "preview", files, commit, idem)


def _deploy_production(owner_uid, project_id, project_name, files, commit, idem) -> dict:
    return _deploy(owner_uid, project_id, project_name, "production", files, commit, idem)


def _rollback_release(owner_uid: str, deployment_id: str) -> dict:
    from app.sitehost import engine as site

    return site.rollback(owner_uid, deployment_id)


def _deployment(owner_uid: str, deployment_id: str) -> dict:
    from app.sitehost import engine as site

    return site.get_deployment(owner_uid, deployment_id)


# name → (implementation, agents allowed, mutates production/code)
TOOLS: dict[str, tuple[Callable[..., Any], frozenset, bool]] = {
    "read_incident": (_read_incident, frozenset({"miso", "bolt"}), False),
    "read_checks": (_read_checks, frozenset({"miso", "bolt"}), False),
    "run_health_checks": (_run_health_checks, frozenset({"miso"}), False),
    "probe": (_probe, frozenset({"miso", "bolt"}), False),
    "seo_check": (_seo_check, frozenset({"miso", "bolt"}), False),
    "read_deployment": (_deployment, frozenset({"miso", "bolt"}), False),
    "read_release_files": (_read_release_files, frozenset({"bolt"}), False),
    "analyze_files": (_analyze_files, frozenset({"bolt"}), False),
    "deploy_preview": (_deploy_preview, frozenset({"bolt"}), True),
    "deploy_production": (_deploy_production, frozenset({"bolt"}), True),
    "rollback_release": (_rollback_release, frozenset({"bolt"}), True),
}

ROLES = {
    "bolt": {
        "name": "Bolt", "title": "Boss Agent · Lead Developer",
        "summary": "The Boss: understands the app, explains the approach, implements fixes, and is the mandatory quality gate. Publishes to production only with an admin's approval.",
    },
    "miso": {
        "name": "Remy", "title": "Maintenance Specialist",
        "summary": "Monitors, diagnoses and guides. Sends findings to Bolt and verifies the live app recovered. Never changes code, deployments or production.",
    },
}


def allowed(agent: str, tool: str) -> bool:
    t = TOOLS.get(tool)
    return bool(t and agent in t[1])


def call(agent: str, tool: str, *args, project_id: str = "", **kwargs):
    """Run a tool as an agent — the single enforcement point."""
    if not allowed(agent, tool):
        audit("MAINT_TOOL_FORBIDDEN", project_id or "-", agent, tool=tool)
        log.warning("%s tried forbidden tool %s", agent, tool)
        raise ToolForbidden(agent, tool)
    fn, _, mutates = TOOLS[tool]
    if mutates:
        audit("MAINT_TOOL_MUTATION", project_id or "-", agent, tool=tool)
    return fn(*args, **kwargs)


class Toolbox:
    """Only the tools granted to one agent, as methods (call(agent, …) underneath)."""

    def __init__(self, agent: str, project_id: str = ""):
        self._agent, self._project_id = agent, project_id
        for name, (_, agents, _) in TOOLS.items():
            if agent in agents:
                setattr(self, name, self._bind(name))

    def _bind(self, name: str):
        def run(*args, **kwargs):
            return call(self._agent, name, *args, project_id=self._project_id, **kwargs)

        run.__name__ = name
        return run


def toolbox(agent: str, project_id: str = "") -> Toolbox:
    return Toolbox(agent, project_id)


def permissions() -> dict:
    """What each agent may do — shown in the UI so the boundary is visible."""
    return {a: {**ROLES[a], "tools": [{"name": n, "mutates": m} for n, (_, ags, m) in TOOLS.items() if a in ags]} for a in ROLES}
