# app/maintenance/api.py
#
# Maintenance IO HTTP API — /api/v1/app/maintenance. Every route needs a
# signed-in user and goes through service.access() (role checks), except the
# browser SDK (public JS) and the ingest endpoint (write-only project key).
#
#   GET    /registry                             components and their config schemas
#   GET    /portfolio                            my projects with health
#   GET    /deployable                           Deployer.io projects I can connect
#   POST   /projects                             create (external website)
#   POST   /projects/connect-deployed            connect a Deployer.io project
#   GET    /projects/{p}                         project + my role
#   PATCH  /projects/{p}                         details / policy / alerting / maintenance window
#   DELETE /projects/{p}
#   GET    /projects/{p}/overview?range=         dashboard
#   POST   /projects/{p}/verify                  prove ownership (file / meta / DNS)
#   GET|POST /projects/{p}/members · DELETE …/members/{id}
#   GET|POST /projects/{p}/components · PATCH|DELETE …/{c} · POST …/{c}/run · GET …/{c}/checks
#   GET    /projects/{p}/incidents?status=&severity=
#   GET    /projects/{p}/incidents/{i} · POST …/diagnose (AI) · POST …/verify · PATCH (assign / investigating)
#   GET    /projects/{p}/repairs?status= · POST /projects/{p}/repairs (manual proposal)
#   POST   /projects/{p}/repairs/{r}/approve|reject|execute|done
#   GET|POST /projects/{p}/channels · PATCH|DELETE …/{c} · POST …/{c}/test · GET /projects/{p}/deliveries
#   GET    /projects/{p}/activity · GET /projects/{p}/snippet
#   GET    /notifications · POST /notifications/read
#   GET    /projects/{p}/seo · PUT …/seo/config · POST|GET …/seo/audits · GET …/seo/audits/{a}
#   GET    /projects/{p}/seo/findings · PATCH …/seo/findings/{f} (dismiss / defer / reopen)
#   GET|POST /projects/{p}/seo/schedules · PATCH|DELETE …/seo/schedules/{s} · GET /seo/timezones
#   GET    /sdk.js?key=                          browser snippet (public)
#   POST   /ingest/{key}                         SDK / commerce events (public, write-only)

from __future__ import annotations

import asyncio
import json
import os
import threading
from datetime import datetime
from typing import Any, Literal, Optional

from fastapi import APIRouter, FastAPI, Query, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from app.core.config import limiter
from app.core.deps import CurrentUser
from app.maintenance import components as reg
from app.maintenance import analysis, diagnosis, incidents, insights, integration, notify, overview, repair, scheduler, service, telemetry, usage
from app.maintenance.service import MaintError

maintenanceAPI = APIRouter(prefix="/api/v1/app/maintenance", tags=["Maintenance IO"])


class ProjectIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=500)
    url: str = Field(default="", max_length=500)
    environment: str = "production"
    project_type: str = "custom"
    framework: str = Field(default="", max_length=80)
    hosting: str = Field(default="", max_length=80)
    components: list[str] = Field(default_factory=list, max_length=10)


class ProjectPatch(BaseModel):
    name: Optional[str] = Field(default=None, max_length=80)
    description: Optional[str] = Field(default=None, max_length=500)
    url: Optional[str] = Field(default=None, max_length=500)
    environment: Optional[str] = None
    project_type: Optional[str] = None
    framework: Optional[str] = None
    hosting: Optional[str] = None
    policy: Optional[dict] = None
    alerting: Optional[dict] = None
    paused_until: Optional[int] = Field(default=None, description="minutes; 0 ends the maintenance window")


class ComponentIn(BaseModel):
    kind: str
    config: dict = Field(default_factory=dict)
    interval_s: Optional[int] = None
    name: str = Field(default="", max_length=80)


class ComponentPatch(BaseModel):
    config: Optional[dict] = None
    clear_secrets: list[str] = Field(default_factory=list)
    enabled: Optional[bool] = None
    interval_s: Optional[int] = None
    name: Optional[str] = None


class MemberIn(BaseModel):
    email: str = Field(max_length=200)
    role: Literal["viewer", "developer", "admin"]


class ChannelIn(BaseModel):
    kind: Literal["email", "slack", "teams", "webhook"]
    label: str = Field(default="", max_length=60)
    url: str = Field(default="", max_length=500)
    secret: str = Field(default="", max_length=200)
    recipients: list[str] = Field(default_factory=list, max_length=50)
    min_severity: Literal["info", "warning", "critical"] = "warning"


class ChannelPatch(BaseModel):
    enabled: Optional[bool] = None
    min_severity: Optional[Literal["info", "warning", "critical"]] = None
    recipients: Optional[list[str]] = None


class ManualRepairIn(BaseModel):
    incident_id: str
    title: str = Field(default="", max_length=120)
    steps: list[str] = Field(min_length=1, max_length=10)


class IncidentPatch(BaseModel):
    assignee: Optional[str] = Field(default=None, max_length=200)
    status: Optional[Literal["investigating"]] = None


def _uid(user) -> dict:
    return dict(user)


# ── registry & portfolio ─────────────────────────────────────────────────────
@maintenanceAPI.get("/registry")
def registry(user: CurrentUser):
    return {"components": reg.public_registry()}


@maintenanceAPI.get("/portfolio")
def portfolio(user: CurrentUser):
    return {"projects": overview.portfolio(_uid(user))}


@maintenanceAPI.get("/deployable")
def deployable(user: CurrentUser):
    return {"projects": integration.deployable(_uid(user))}


# ── projects ─────────────────────────────────────────────────────────────────
@maintenanceAPI.post("/projects", status_code=201)
@limiter.limit("20/minute")
def create_project(request: Request, body: ProjectIn, user: CurrentUser):
    proj = service.create_project(_uid(user), body.model_dump(exclude={"components"}))
    a = service.access(_uid(user), proj["id"])
    added, skipped = [], []
    for kind in body.components:
        try:
            added.append(service.add_component(a, kind, {})["kind"])
        except MaintError as e:
            skipped.append({"kind": kind, "reason": e.message})
    return {**proj, "components_added": added, "components_skipped": skipped}


class ConnectIn(BaseModel):
    site_project_id: str = Field(min_length=1, max_length=64)


@maintenanceAPI.post("/projects/connect-deployed", status_code=201)
@limiter.limit("20/minute")
def connect_deployed(request: Request, body: ConnectIn, user: CurrentUser):
    return integration.connect_deployed(_uid(user), body.site_project_id)


@maintenanceAPI.get("/projects/{project_id}")
def get_project(project_id: str, user: CurrentUser):
    a = service.access(_uid(user), project_id)
    return service.public_project(a.project, a.role)


@maintenanceAPI.patch("/projects/{project_id}")
def patch_project(project_id: str, body: ProjectPatch, user: CurrentUser):
    a = service.access(_uid(user), project_id)
    return service.update_project(a, body.model_dump(exclude_unset=True))


@maintenanceAPI.delete("/projects/{project_id}", status_code=204)
def delete_project(project_id: str, user: CurrentUser):
    service.delete_project(service.access(_uid(user), project_id))


class ActiveIn(BaseModel):
    active: bool


@maintenanceAPI.post("/projects/{project_id}/monitoring")
def set_monitoring(project_id: str, body: ActiveIn, user: CurrentUser):
    """Activate / pause all of a project's monitoring."""
    return service.set_active(service.access(_uid(user), project_id), body.active)


@maintenanceAPI.get("/projects/{project_id}/overview")
def project_overview(project_id: str, user: CurrentUser, range: Literal["1h", "24h", "7d", "30d"] = "24h"):  # noqa: A002
    return overview.project_overview(service.access(_uid(user), project_id), range)


@maintenanceAPI.post("/projects/{project_id}/verify")
@limiter.limit("10/minute")
def verify(request: Request, project_id: str, user: CurrentUser):
    return service.verify_ownership(service.access(_uid(user), project_id))


@maintenanceAPI.get("/projects/{project_id}/snippet")
def snippet(project_id: str, request: Request, user: CurrentUser):
    a = service.access(_uid(user), project_id, "manage_components")
    base = str(request.base_url).rstrip("/")
    return {
        "script": f'<script src="{base}/api/v1/app/maintenance/sdk.js?key={a.project.ingest_key}" data-release="" defer></script>',
        "ingest_url": f"{base}/api/v1/app/maintenance/ingest/{a.project.ingest_key}",
        "commerce_example": {"events": [{"type": "order_ok"}, {"type": "payment_failed", "message": "card_declined"}]},
        "usage_url": f"{base}/api/v1/app/maintenance/usage/{a.project.ingest_key}",
        "usage_example": {"events": [{"provider": "openai", "model": "gpt-4o-mini", "agent": "support-bot", "environment": "production", "status": 200, "latency_ms": 840,
                                      "input_tokens": 1200, "output_tokens": 300, "cost_usd": None, "retries": 0}]},
    }


# ── members ──────────────────────────────────────────────────────────────────
@maintenanceAPI.get("/projects/{project_id}/members")
def members(project_id: str, user: CurrentUser):
    return {"members": service.list_members(service.access(_uid(user), project_id))}


@maintenanceAPI.post("/projects/{project_id}/members")
@limiter.limit("30/minute")
def add_member(request: Request, project_id: str, body: MemberIn, user: CurrentUser):
    return {"members": service.set_member(service.access(_uid(user), project_id), body.email, body.role)}


@maintenanceAPI.delete("/projects/{project_id}/members/{member_id}")
def remove_member(project_id: str, member_id: int, user: CurrentUser):
    return {"members": service.remove_member(service.access(_uid(user), project_id), member_id)}


# ── components ───────────────────────────────────────────────────────────────
@maintenanceAPI.get("/projects/{project_id}/components")
def components(project_id: str, request: Request, user: CurrentUser):
    a = service.access(_uid(user), project_id)
    comps = service.list_components(a)
    if a.can("manage_components"):
        base = str(request.base_url).rstrip("/")
        for c in comps:
            if c["kind"] == "heartbeat":
                c["ping_url"] = f"{base}/api/v1/app/maintenance/heartbeat/{a.project.ingest_key}/{c['id']}"
            if c["kind"] in ("database", "infrastructure"):
                c["report_url"] = f"{base}/api/v1/app/maintenance/report/{a.project.ingest_key}/{c['id']}"
    return {"components": comps, "registry": reg.public_registry(a.project)}


@maintenanceAPI.post("/projects/{project_id}/components/{component_id}/accept-content")
def accept_content(project_id: str, component_id: str, user: CurrentUser):
    """The page changed on purpose: make the current version the new baseline."""
    from app.maintenance import extra_components as extra
    from app.maintenance.models import MaintComponent

    a = service.access(_uid(user), project_id, "manage_components")
    with service.session() as s:
        c = s.get(MaintComponent, component_id)
        if not c or c.project_id != project_id or c.kind != "content":
            raise MaintError("NOT_FOUND", "Content component not found.", 404)
        extra.accept_content(project_id, component_id, s)
    service.log_activity(project_id, "component", "Accepted the page's new content as the baseline", a.actor, component_id=component_id)
    out = scheduler.run_component(component_id, reason="manual")
    return {"check": out}


@maintenanceAPI.post("/projects/{project_id}/components", status_code=201)
@limiter.limit("30/minute")
def add_component(request: Request, project_id: str, body: ComponentIn, user: CurrentUser):
    return service.add_component(service.access(_uid(user), project_id), body.kind, body.config, body.interval_s, body.name)


@maintenanceAPI.patch("/projects/{project_id}/components/{component_id}")
def patch_component(project_id: str, component_id: str, body: ComponentPatch, user: CurrentUser):
    return service.update_component(service.access(_uid(user), project_id), component_id, body.model_dump(exclude_unset=True))


@maintenanceAPI.delete("/projects/{project_id}/components/{component_id}", status_code=204)
def delete_component(project_id: str, component_id: str, user: CurrentUser):
    service.remove_component(service.access(_uid(user), project_id), component_id)


@maintenanceAPI.post("/projects/{project_id}/components/{component_id}/run")
@limiter.limit("20/minute")
def run_component(request: Request, project_id: str, component_id: str, user: CurrentUser):
    a = service.access(_uid(user), project_id, "manage_components")
    comps = {c["id"]: c for c in service.list_components(a)}
    if component_id not in comps:
        raise MaintError("NOT_FOUND", "Component not found.", 404)
    if not comps[component_id]["enabled"]:
        raise MaintError("PAUSED", "The component is paused — enable it first.", 409)
    out = scheduler.run_component(component_id, reason="manual")
    service.log_activity(project_id, "check", f"{comps[component_id]['name']}: checked now by {a.actor}", a.actor)
    return {"check": out, "component": next(c for c in service.list_components(a) if c["id"] == component_id)}


@maintenanceAPI.get("/projects/{project_id}/components/{component_id}/checks")
def component_checks(project_id: str, component_id: str, user: CurrentUser, limit: int = Query(50, ge=1, le=500)):
    return {"checks": service.checks(service.access(_uid(user), project_id), component_id, limit)}


# ── incidents ────────────────────────────────────────────────────────────────
@maintenanceAPI.get("/projects/{project_id}/incidents")
def list_incidents(project_id: str, user: CurrentUser, status: Optional[str] = None, severity: Optional[Literal["info", "warning", "critical"]] = None):
    service.access(_uid(user), project_id)
    return {"incidents": incidents.list_incidents(project_id, status, severity)}


@maintenanceAPI.get("/projects/{project_id}/incidents/{incident_id}")
def get_incident(project_id: str, incident_id: str, user: CurrentUser):
    a = service.access(_uid(user), project_id)
    inc = incidents.get_incident(project_id, incident_id)
    inc["repairs"] = [r for r in repair.list_repairs(project_id) if r["incident_id"] == incident_id]
    inc["checks"] = service.checks(a, inc["component_id"], 10) if inc.get("component_id") and _component_exists(inc["component_id"]) else []
    return inc


def _component_exists(cid: str) -> bool:
    from app.maintenance.models import MaintComponent

    with service.session() as s:
        return s.get(MaintComponent, cid) is not None


@maintenanceAPI.patch("/projects/{project_id}/incidents/{incident_id}")
def patch_incident(project_id: str, incident_id: str, body: IncidentPatch, user: CurrentUser):
    from app.maintenance.models import MaintIncident

    a = service.access(_uid(user), project_id, "propose_repair")
    with service.session() as s:
        inc = s.get(MaintIncident, incident_id)
        if not inc or inc.project_id != project_id:
            raise MaintError("NOT_FOUND", "Incident not found.", 404)
        if body.assignee is not None:
            if body.assignee and body.assignee.lower() not in service.member_emails(project_id):
                raise MaintError("INVALID", "Assign incidents to project members.")
            inc.assignee = body.assignee.lower() or None
            incidents.event(s, inc.id, "note", f"Assigned to {inc.assignee or 'nobody'}", a.actor)
        if body.status == "investigating" and inc.status in ("open", "reopened"):
            inc.status = "investigating"
            incidents.event(s, inc.id, "status", f"{a.actor} is investigating.", a.actor)
        s.add(inc)
        s.commit()
    return incidents.get_incident(project_id, incident_id)


@maintenanceAPI.post("/projects/{project_id}/incidents/{incident_id}/diagnose")
@limiter.limit("10/minute")
async def diagnose(request: Request, project_id: str, incident_id: str, user: CurrentUser):
    from app.maintenance.models import MaintIncident

    a = await run_in_threadpool(service.access, _uid(user), project_id, "propose_repair")
    inc = await run_in_threadpool(incidents.get_incident, project_id, incident_id)
    chks = await run_in_threadpool(service.checks, a, inc["component_id"], 8) if inc.get("component_id") and _component_exists(inc["component_id"]) else []
    # Credits: a Maintenance IO operation — reserve max(350, estimate) on the
    # project owner's wallet, capture only the measured usage, release the rest.
    from app.ace import engine as ace, metering
    from app.ace.errors import AceError
    from app.maintenance import credits

    try:
        task = await run_in_threadpool(lambda: ace.begin(owner_id=a.project.owner_uid, user_id=str(user.get("uid") or a.project.owner_uid), action=credits.DIAGNOSE,
                                                         prompt=str(inc.get("title") or ""), project_id=project_id))
    except AceError as e:
        return JSONResponse(status_code=e.status, content=e.body())
    try:
        with metering.bound(task.id):
            result = await diagnosis.ai(inc, chks)
    except RuntimeError as e:
        await run_in_threadpool(ace.finish, task.id, "provider_failure", str(e)[:300])
        raise MaintError("AI_UNAVAILABLE", str(e), 503) from None
    except BaseException as e:
        await run_in_threadpool(ace.finish, task.id, "platform_failure", type(e).__name__)
        raise
    await run_in_threadpool(ace.finish, task.id, "success")

    def save():
        with service.session() as s:
            row = s.get(MaintIncident, incident_id)
            row.diagnosis = {**(row.diagnosis or {}), "ai": result}
            incidents.event(s, row.id, "diagnosis", f"AI hypothesis ({result['model']}): {result['summary'][:300]}", a.actor)
            s.add(row)
            s.commit()
        service.log_activity(project_id, "diagnosis", "AI diagnosis requested", a.actor, incident_id=incident_id)

    await run_in_threadpool(save)
    return await run_in_threadpool(incidents.get_incident, project_id, incident_id)


@maintenanceAPI.post("/projects/{project_id}/incidents/{incident_id}/verify")
@limiter.limit("20/minute")
def verify_incident(request: Request, project_id: str, incident_id: str, user: CurrentUser):
    a = service.access(_uid(user), project_id, "manage_components")
    inc = incidents.get_incident(project_id, incident_id)
    if not inc.get("component_id") or not _component_exists(inc["component_id"]):
        raise MaintError("NO_COMPONENT", "This incident's component was removed; nothing to verify against.", 409)
    out = scheduler.run_component(inc["component_id"], reason="verification")
    service.log_activity(project_id, "verification", f"Verification check run by {a.actor}", a.actor, incident_id=incident_id)
    return {"check": out, "incident": incidents.get_incident(project_id, incident_id)}


# ── repairs ──────────────────────────────────────────────────────────────────
@maintenanceAPI.get("/projects/{project_id}/repairs")
def list_repairs(project_id: str, user: CurrentUser, status: Optional[str] = None):
    service.access(_uid(user), project_id)
    return {"repairs": repair.list_repairs(project_id, status)}


@maintenanceAPI.post("/projects/{project_id}/repairs", status_code=201)
def propose(project_id: str, body: ManualRepairIn, user: CurrentUser):
    return repair.propose_manual(service.access(_uid(user), project_id), body.incident_id, body.title, body.steps)


class RejectIn(BaseModel):
    reason: str = Field(default="", max_length=300)


@maintenanceAPI.post("/projects/{project_id}/repairs/{repair_id}/approve")
@limiter.limit("20/minute")
def approve(request: Request, project_id: str, repair_id: str, user: CurrentUser):
    return repair.approve(service.access(_uid(user), project_id), repair_id)


@maintenanceAPI.post("/projects/{project_id}/repairs/{repair_id}/reject")
def reject(project_id: str, repair_id: str, body: RejectIn, user: CurrentUser):
    return repair.reject(service.access(_uid(user), project_id), repair_id, body.reason)


@maintenanceAPI.post("/projects/{project_id}/repairs/{repair_id}/execute")
@limiter.limit("20/minute")
def execute(request: Request, project_id: str, repair_id: str, user: CurrentUser):
    return repair.execute(service.access(_uid(user), project_id), repair_id)


@maintenanceAPI.post("/projects/{project_id}/repairs/{repair_id}/done")
def mark_done(project_id: str, repair_id: str, user: CurrentUser):
    return repair.mark_done(service.access(_uid(user), project_id), repair_id)


# ── notifications ────────────────────────────────────────────────────────────
@maintenanceAPI.get("/projects/{project_id}/channels")
def channels(project_id: str, user: CurrentUser):
    service.access(_uid(user), project_id)
    return {"channels": notify.list_channels(project_id)}


@maintenanceAPI.post("/projects/{project_id}/channels", status_code=201)
@limiter.limit("20/minute")
def add_channel(request: Request, project_id: str, body: ChannelIn, user: CurrentUser):
    return notify.add_channel(service.access(_uid(user), project_id), body.model_dump())


@maintenanceAPI.patch("/projects/{project_id}/channels/{channel_id}")
def patch_channel(project_id: str, channel_id: str, body: ChannelPatch, user: CurrentUser):
    return notify.update_channel(service.access(_uid(user), project_id), channel_id, body.model_dump(exclude_unset=True))


@maintenanceAPI.delete("/projects/{project_id}/channels/{channel_id}", status_code=204)
def delete_channel(project_id: str, channel_id: str, user: CurrentUser):
    notify.remove_channel(service.access(_uid(user), project_id), channel_id)


@maintenanceAPI.post("/projects/{project_id}/channels/{channel_id}/test")
@limiter.limit("6/minute")
def test_channel(request: Request, project_id: str, channel_id: str, user: CurrentUser):
    return notify.test_channel(service.access(_uid(user), project_id), channel_id)


@maintenanceAPI.get("/projects/{project_id}/deliveries")
def deliveries(project_id: str, user: CurrentUser):
    service.access(_uid(user), project_id)
    return {"deliveries": notify.deliveries(project_id)}


@maintenanceAPI.get("/projects/{project_id}/activity")
def project_activity(project_id: str, user: CurrentUser, limit: int = Query(100, ge=1, le=500)):
    return {"activity": service.activity(service.access(_uid(user), project_id), limit)}


@maintenanceAPI.get("/notifications")
def inbox(user: CurrentUser):
    return notify.inbox(_uid(user))


class ReadIn(BaseModel):
    ids: list[int] = Field(default_factory=list, max_length=200)


@maintenanceAPI.post("/notifications/read")
def mark_read(body: ReadIn, user: CurrentUser):
    notify.mark_read(_uid(user), body.ids or None)
    return {"ok": True}


# ── public: browser SDK & ingest ────────────────────────────────────────────
@maintenanceAPI.get("/sdk.js")
def sdk(request: Request, key: str = Query(..., min_length=10, max_length=80, pattern=r"^mio_[0-9a-f]+$")):
    base = str(request.base_url).rstrip("/")
    return Response(telemetry.snippet(key, base), media_type="application/javascript", headers={"Cache-Control": "public, max-age=3600", "Access-Control-Allow-Origin": "*"})


@maintenanceAPI.api_route("/heartbeat/{key}/{component_id}", methods=["GET", "POST", "HEAD"])
@limiter.limit("120/minute")
def heartbeat(request: Request, key: str, component_id: str, status: str = Query("ok", pattern="^(ok|fail)$"), message: str = Query("", max_length=300)):
    """A job checks in (public, like the ingest key): ?status=fail&message=… reports a failed run."""
    from sqlmodel import select as _select

    from app.maintenance import extra_components as extra
    from app.maintenance.models import MaintComponent, MaintProject

    with service.session() as s:
        proj = s.exec(_select(MaintProject).where(MaintProject.ingest_key == key)).first()
        comp = s.get(MaintComponent, component_id)
        if not proj or not comp or comp.project_id != proj.id or comp.kind != "heartbeat":
            return JSONResponse({"error": {"code": "NOT_FOUND", "message": "Unknown heartbeat."}}, status_code=404)
        extra.record_ping(proj.id, comp.id, status == "ok", message, s)
    return JSONResponse({"ok": True, "recorded": status}, status_code=200)


@maintenanceAPI.post("/report/{key}/{component_id}")
@limiter.limit("120/minute")
async def push_report(request: Request, key: str, component_id: str):
    """Database / server health from your app or a cron script (public, write-only key; ≤ 16 KB JSON)."""
    from sqlmodel import select as _select

    from app.maintenance import ops_components as ops
    from app.maintenance.models import MaintComponent, MaintProject

    raw = await request.body()
    if len(raw) > ops.MAX_REPORT:
        return JSONResponse({"error": {"code": "TOO_LARGE", "message": "Report over 16 KB."}}, status_code=413)
    try:
        payload = json.loads(raw or b"{}")
    except ValueError:
        return JSONResponse({"error": {"code": "INVALID", "message": "Body must be a JSON object."}}, status_code=400)
    if not isinstance(payload, dict):
        return JSONResponse({"error": {"code": "INVALID", "message": "Body must be a JSON object."}}, status_code=400)

    def save():
        with service.session() as s:
            proj = s.exec(_select(MaintProject).where(MaintProject.ingest_key == key)).first()
            comp = s.get(MaintComponent, component_id)
            if not proj or not comp or comp.project_id != proj.id or comp.kind not in ops.REPORT_KINDS:
                return False
            ops.record_report(proj.id, comp.id, payload, s)
            return True

    if not await run_in_threadpool(save):
        return JSONResponse({"error": {"code": "NOT_FOUND", "message": "Unknown report URL."}}, status_code=404)
    return JSONResponse({"recorded": True}, status_code=202)


# ── API usage & cost ─────────────────────────────────────────────────────────
@maintenanceAPI.post("/usage/{key}")
@limiter.limit("600/minute")
async def usage_ingest(request: Request, key: str):
    """Usage events from your services (public, write-only key; counts and metadata only)."""
    raw = await request.body()
    if len(raw) > 256 * 1024:
        return JSONResponse({"error": {"code": "TOO_LARGE", "message": "Payload over 256 KB."}}, status_code=413)
    try:
        payload = json.loads(raw or b"{}")
    except ValueError:
        return JSONResponse({"error": {"code": "INVALID", "message": "Body must be JSON."}}, status_code=400)
    try:
        out = await run_in_threadpool(usage.ingest, key, payload)
    except MaintError as e:
        return JSONResponse({"error": {"code": e.code, "message": e.message}}, status_code=e.status)
    return JSONResponse(out, status_code=202)


@maintenanceAPI.get("/projects/{project_id}/usage")
def usage_summary(project_id: str, user: CurrentUser, range: Literal["1h", "24h", "7d", "30d"] = "24h"):  # noqa: A002
    service.access(_uid(user), project_id)
    return usage.summary(project_id, range)


class BudgetsIn(BaseModel):
    daily_usd: Optional[float] = Field(default=None, ge=0, le=1_000_000)
    monthly_usd: Optional[float] = Field(default=None, ge=0, le=10_000_000)


@maintenanceAPI.put("/projects/{project_id}/budgets")
def put_budgets(project_id: str, body: BudgetsIn, user: CurrentUser):
    return usage.set_budgets(service.access(_uid(user), project_id), body.daily_usd, body.monthly_usd)


# ── analysis, dashboard, infrastructure, reports, integrations ──────────────
@maintenanceAPI.post("/projects/{project_id}/analyze")
@limiter.limit("6/minute")
def analyze(request: Request, project_id: str, user: CurrentUser):
    a = service.access(_uid(user), project_id, "manage_components")
    return analysis.analyze(a.project, a.actor)


@maintenanceAPI.get("/projects/{project_id}/analysis")
def get_analysis(project_id: str, user: CurrentUser):
    service.access(_uid(user), project_id)
    return {"analysis": analysis.latest(project_id)}


class ApplyIn(BaseModel):
    keys: list[str] = Field(min_length=1, max_length=20)


@maintenanceAPI.post("/projects/{project_id}/analysis/apply")
def apply_recommendations(project_id: str, body: ApplyIn, user: CurrentUser):
    """Add the chosen recommended components (with the analysis's suggested settings)."""
    a = service.access(_uid(user), project_id, "manage_components")
    recs = {r["key"]: r for r in ((analysis.latest(project_id) or {}).get("recommendations") or [])}
    added, skipped = [], []
    for key in body.keys:
        r = recs.get(key)
        if not r:
            skipped.append({"kind": key, "reason": "Not in the latest analysis."})
        elif r["installed"]:
            skipped.append({"kind": key, "reason": "Already installed."})
        else:
            try:
                added.append(service.add_component(a, key, r.get("config") or {})["kind"])
            except MaintError as e:
                skipped.append({"kind": key, "reason": e.message})
    return {"added": added, "skipped": skipped}


@maintenanceAPI.get("/projects/{project_id}/dashboard")
def get_dashboard(project_id: str, user: CurrentUser):
    service.access(_uid(user), project_id)
    return insights.dashboard(project_id)


class DashboardIn(BaseModel):
    layout: list[str] = Field(max_length=20)


@maintenanceAPI.put("/projects/{project_id}/dashboard")
def put_dashboard(project_id: str, body: DashboardIn, user: CurrentUser):
    return insights.save_dashboard(service.access(_uid(user), project_id), body.layout)


@maintenanceAPI.get("/projects/{project_id}/infrastructure")
def get_infrastructure(project_id: str, user: CurrentUser):
    a = service.access(_uid(user), project_id)
    return insights.infrastructure(a.project)


@maintenanceAPI.put("/projects/{project_id}/cost-rates")
def put_rates(project_id: str, body: dict, user: CurrentUser):
    return insights.set_rates(service.access(_uid(user), project_id), body)


class BillIn(BaseModel):
    provider: str = Field(min_length=1, max_length=60)
    month: str = Field(pattern=r"^20\d\d-(0[1-9]|1[0-2])$")
    amount_usd: float = Field(ge=0, le=10_000_000)
    note: str = Field(default="", max_length=200)


@maintenanceAPI.post("/projects/{project_id}/bills")
def add_bill(project_id: str, body: BillIn, user: CurrentUser):
    return insights.add_bill(service.access(_uid(user), project_id), body.provider, body.month, body.amount_usd, body.note)


@maintenanceAPI.delete("/projects/{project_id}/bills/{bill_id}")
def remove_bill(project_id: str, bill_id: str, user: CurrentUser):
    return insights.remove_bill(service.access(_uid(user), project_id), bill_id)


@maintenanceAPI.get("/projects/{project_id}/report")
def get_report(project_id: str, user: CurrentUser, period: Literal["day", "week"] = "week"):
    a = service.access(_uid(user), project_id)
    out = insights.report(a.project, period)
    from app.maintenance.usage import get_prefs

    out["prefs"] = get_prefs(project_id).reports or {}
    return out


class ReportPrefsIn(BaseModel):
    weekly: bool


@maintenanceAPI.put("/projects/{project_id}/report-prefs")
def put_report_prefs(project_id: str, body: ReportPrefsIn, user: CurrentUser):
    return insights.set_report_prefs(service.access(_uid(user), project_id), body.weekly)


@maintenanceAPI.post("/projects/{project_id}/report/send")
@limiter.limit("6/minute")
def send_report(request: Request, project_id: str, user: CurrentUser, period: Literal["day", "week"] = "week"):
    a = service.access(_uid(user), project_id, "connect_integrations")
    rep = insights.report(a.project, period)
    notify.deliver(a.project, None, "report", f"{'Weekly' if period == 'week' else 'Daily'} report: {a.project.name}", rep["text"], "info")
    service.log_activity(project_id, "report", f"{period.capitalize()} report sent by {a.actor}", a.actor)
    return {"sent": True, "deliveries": notify.deliveries(project_id)[:10]}


@maintenanceAPI.get("/projects/{project_id}/integrations")
def get_integrations(project_id: str, user: CurrentUser):
    a = service.access(_uid(user), project_id)
    return {"integrations": insights.integrations(a.project)}


# ── Bolt (Lead Developer) & Remy (Maintenance Specialist) ───────────────────
@maintenanceAPI.get("/agents")
def agents(user: CurrentUser):
    """The two agents' roles and exactly which tools each may use."""
    from app.maintenance import crew_tools

    return crew_tools.permissions()


@maintenanceAPI.post("/projects/{project_id}/incidents/{incident_id}/handoff")
@limiter.limit("10/minute")
def handoff(request: Request, project_id: str, incident_id: str, user: CurrentUser):
    """Remy sends its findings on this incident to Bolt (opens a task, or returns the open one)."""
    from app.maintenance import miso

    return miso.send_to_bolt(service.access(_uid(user), project_id), incident_id)


@maintenanceAPI.get("/projects/{project_id}/tasks")
def list_tasks(project_id: str, user: CurrentUser):
    from app.maintenance import tasks

    service.access(_uid(user), project_id)
    return {"tasks": tasks.list_tasks(project_id)}


@maintenanceAPI.get("/projects/{project_id}/tasks/{task_id}")
def task_detail(project_id: str, task_id: str, user: CurrentUser):
    from app.maintenance import tasks

    service.access(_uid(user), project_id)
    return tasks.detail(project_id, task_id)


class TaskDecisionIn(BaseModel):
    reason: str = Field(default="", max_length=300)


@maintenanceAPI.post("/projects/{project_id}/tasks/{task_id}/approve-approach")
def task_approve_approach(project_id: str, task_id: str, user: CurrentUser):
    from app.maintenance import bolt

    return bolt.approve_approach(service.access(_uid(user), project_id), task_id)


@maintenanceAPI.post("/projects/{project_id}/tasks/{task_id}/reject-approach")
def task_reject_approach(project_id: str, task_id: str, body: TaskDecisionIn, user: CurrentUser):
    from app.maintenance import bolt

    return bolt.reject_approach(service.access(_uid(user), project_id), task_id, body.reason)


@maintenanceAPI.post("/projects/{project_id}/tasks/{task_id}/publish")
@limiter.limit("6/minute")
def task_publish(request: Request, project_id: str, task_id: str, user: CurrentUser):
    """Admin approval: publish the quality-gated change to production."""
    from app.maintenance import bolt

    return bolt.publish(service.access(_uid(user), project_id), task_id)


@maintenanceAPI.post("/projects/{project_id}/tasks/{task_id}/decline")
def task_decline(project_id: str, task_id: str, user: CurrentUser):
    from app.maintenance import bolt

    return bolt.decline_publish(service.access(_uid(user), project_id), task_id)


@maintenanceAPI.post("/projects/{project_id}/tasks/{task_id}/cancel")
def task_cancel(project_id: str, task_id: str, user: CurrentUser):
    from app.maintenance import bolt

    return bolt.cancel(service.access(_uid(user), project_id), task_id)


# ── SEO (seo.py / seo_audit.py) ──────────────────────────────────────────────
class SeoConfigIn(BaseModel):
    enabled: Optional[bool] = None
    start_path: Optional[str] = Field(None, max_length=200)
    include_paths: Optional[list[str]] = Field(None, max_length=20)
    exclude_paths: Optional[list[str]] = Field(None, max_length=20)
    max_pages: Optional[int] = None
    max_depth: Optional[int] = None
    timeout_s: Optional[int] = None
    respect_robots: Optional[bool] = None
    budget: Optional[dict[str, int]] = None
    rules: Optional[dict[str, Any]] = None


class SeoScheduleIn(BaseModel):
    enabled: Optional[bool] = None
    frequency: Optional[Literal["daily", "weekly", "monthly", "custom"]] = None
    time_of_day: Optional[str] = Field(None, max_length=5)
    weekday: Optional[int] = None
    day_of_month: Optional[int] = None
    interval_hours: Optional[int] = None
    timezone: Optional[str] = Field(None, max_length=64)
    window_minutes: Optional[int] = None
    catch_up: Optional[bool] = None
    max_pages: Optional[int] = None
    max_retries: Optional[int] = None


class SeoFindingIn(BaseModel):
    action: Literal["dismiss", "defer", "reopen"]
    until: Optional[datetime] = None
    note: str = Field("", max_length=500)


def _set(body: BaseModel) -> dict:
    return body.model_dump(exclude_unset=True)


@maintenanceAPI.get("/projects/{project_id}/seo")
def seo_overview(project_id: str, user: CurrentUser):
    from app.maintenance import seo

    a = service.access(_uid(user), project_id)
    return {**seo.overview(project_id), "role": a.role, "can": {k: a.can(k) for k in ("manage_components", "change_policies", "propose_repair")}}


@maintenanceAPI.put("/projects/{project_id}/seo/config")
def seo_config(project_id: str, body: SeoConfigIn, user: CurrentUser):
    from app.maintenance import seo

    return seo.update_config(service.access(_uid(user), project_id), _set(body))


@maintenanceAPI.post("/projects/{project_id}/seo/audits", status_code=202)
@limiter.limit("6/minute")
def seo_run(request: Request, project_id: str, user: CurrentUser):
    from app.maintenance import seo

    key = request.headers.get("idempotency-key")
    return seo.start_manual(service.access(_uid(user), project_id), f"manual:{key[:80]}" if key else None)


@maintenanceAPI.get("/projects/{project_id}/seo/audits")
def seo_audits(project_id: str, user: CurrentUser, limit: int = Query(30, ge=1, le=200)):
    from app.maintenance import seo

    service.access(_uid(user), project_id)
    return {"audits": seo.list_audits(project_id, limit)}


@maintenanceAPI.get("/projects/{project_id}/seo/audits/{audit_id}")
def seo_audit_detail(project_id: str, audit_id: str, user: CurrentUser):
    from app.maintenance import seo

    service.access(_uid(user), project_id)
    return seo.audit_detail(project_id, audit_id)


@maintenanceAPI.get("/projects/{project_id}/seo/findings")
def seo_findings(project_id: str, user: CurrentUser, status: Optional[Literal["open", "deferred", "dismissed", "resolved"]] = None,
                 severity: Optional[Literal["info", "warning", "critical"]] = None, category: Optional[str] = Query(None, max_length=40)):
    from app.maintenance import seo

    service.access(_uid(user), project_id)
    return {"findings": seo.list_findings(project_id, status, severity, category)}


@maintenanceAPI.patch("/projects/{project_id}/seo/findings/{finding_id}")
def seo_finding_act(project_id: str, finding_id: str, body: SeoFindingIn, user: CurrentUser):
    from app.maintenance import seo

    return seo.act_on_finding(service.access(_uid(user), project_id), finding_id, body.action, body.until, body.note)


@maintenanceAPI.post("/projects/{project_id}/seo/findings/{finding_id}/send-to-bolt", status_code=201)
@limiter.limit("10/minute")
def seo_send_to_bolt(request: Request, project_id: str, finding_id: str, user: CurrentUser):
    from app.maintenance import seo

    return seo.send_to_bolt(service.access(_uid(user), project_id), finding_id)


@maintenanceAPI.get("/projects/{project_id}/seo/schedules")
def seo_schedules(project_id: str, user: CurrentUser):
    from app.maintenance import seo

    service.access(_uid(user), project_id)
    return {"schedules": seo.list_schedules(project_id)}


@maintenanceAPI.post("/projects/{project_id}/seo/schedules", status_code=201)
def seo_schedule_add(project_id: str, body: SeoScheduleIn, user: CurrentUser):
    from app.maintenance import seo

    return seo.create_schedule(service.access(_uid(user), project_id), _set(body))


@maintenanceAPI.patch("/projects/{project_id}/seo/schedules/{schedule_id}")
def seo_schedule_edit(project_id: str, schedule_id: str, body: SeoScheduleIn, user: CurrentUser):
    from app.maintenance import seo

    return seo.update_schedule(service.access(_uid(user), project_id), schedule_id, _set(body))


@maintenanceAPI.delete("/projects/{project_id}/seo/schedules/{schedule_id}", status_code=204)
def seo_schedule_delete(project_id: str, schedule_id: str, user: CurrentUser):
    from app.maintenance import seo

    seo.delete_schedule(service.access(_uid(user), project_id), schedule_id)
    return Response(status_code=204)


@maintenanceAPI.get("/seo/timezones")
def seo_timezones(user: CurrentUser):
    from app.maintenance import seo

    return {"timezones": seo.timezones()}


@maintenanceAPI.post("/ingest/{key}")
@limiter.limit("240/minute")
async def ingest(request: Request, key: str):
    raw = await request.body()
    if len(raw) > 64 * 1024:
        return JSONResponse({"error": {"code": "TOO_LARGE", "message": "Payload over 64 KB."}}, status_code=413, headers={"Access-Control-Allow-Origin": "*"})
    try:
        payload = json.loads(raw or b"{}")
    except ValueError:
        return JSONResponse({"error": {"code": "INVALID", "message": "Body must be JSON."}}, status_code=400, headers={"Access-Control-Allow-Origin": "*"})
    try:
        out = await run_in_threadpool(telemetry.ingest, key, payload)
    except MaintError as e:
        return JSONResponse({"error": {"code": e.code, "message": e.message}}, status_code=e.status, headers={"Access-Control-Allow-Origin": "*"})
    return JSONResponse(out, status_code=202, headers={"Access-Control-Allow-Origin": "*"})


def _maint_error(_: Request, exc: MaintError) -> JSONResponse:
    return JSONResponse({"error": {"code": exc.code, "message": exc.message}}, status_code=exc.status)


def install(app: FastAPI, *, start_worker: bool = True) -> None:
    """Routes, error shape, and (inline mode) the scheduler thread."""
    from app.maintenance import models as _models  # noqa: F401 — register tables (an `import app…` here would shadow the `app` argument)

    app.include_router(maintenanceAPI)
    app.add_exception_handler(MaintError, _maint_error)  # type: ignore[arg-type]
    integration.ACTIVE = True
    if not start_worker:
        return
    stop = threading.Event()

    def _start() -> None:  # maint_* tables come from the migrations (app/core/migrate.py)
        if scheduler.mode() == "external":
            return
        threading.Thread(target=scheduler.loop, args=(stop,), name="maintenance-scheduler", daemon=True).start()

    # Starlette 1.x dropped add_event_handler; FastAPI keeps on_event.
    app.on_event("startup")(_start)
    app.on_event("shutdown")(stop.set)
    _ = (asyncio, os, Any)
