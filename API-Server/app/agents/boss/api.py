# app/agents/boss/api.py
#
# HTTP surface for the Boss workflow (/api/v1/app/boss). Signed-in only; a
# user sees and acts on their own runs. Production releases need the user's
# explicit approval (unless BOSS_AUTO_PROMOTE is set by the operator).
#
#   POST /runs                    start a run from a request
#   GET  /runs · /runs/{id}       progress, plan, agent results, gate, release
#   POST /runs/{id}/approve-release · /keep-preview · /retry · /cancel
#   GET  /runs/{id}/state         the canonical project state (assembled from the sources)
#   GET  /runs/{id}/stages        every stage gate: status, attempts, Bolt's last decision
#   GET  /runs/{id}/reviews       the append-only Bolt review records (?stage=)
#   GET  /workflow                the states, transitions, stages and agent roles

from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator

from app.core.config import limiter
from app.core.deps import CurrentUser

from . import delivery, stages, workflow

bossAPI = APIRouter(prefix="/api/v1/app/boss", tags=["Boss Agent workflow"])


def _user(user) -> dict:
    return user if isinstance(user, dict) else {"uid": getattr(user, "uid", None), "email": getattr(user, "email", "")}


class SeoScheduleIn(BaseModel):
    frequency: Literal["daily", "weekly", "monthly", "custom"] = "weekly"
    time_of_day: str = Field("03:00", max_length=5)
    weekday: int = 0
    day_of_month: int = 1
    interval_hours: int = 24
    timezone: str = Field("UTC", max_length=64)


class SeoOptionsIn(BaseModel):
    initial_audit: bool = False             # run the static audit after the release is live
    schedule: Optional[SeoScheduleIn] = None  # dynamic SEO — off unless given


class DiscoveryIn(BaseModel):
    """Blueprint.io's discovery output (UI: prompt-entry spec.js → specText)."""
    spec_text: str = Field(min_length=1, max_length=8000)
    assumptions: list[str] = Field(default_factory=list, max_length=40)

    @field_validator("assumptions")
    @classmethod
    def _assumption_length(cls, items: list[str]) -> list[str]:
        # The list is capped at 40; each line is capped too so the total stays small.
        if any(len(item) > 500 for item in items):
            raise ValueError("each assumption must be 500 characters or fewer")
        return items
    approved: bool = False
    answered: int = Field(0, ge=0, le=100)


class RunOptionsIn(BaseModel):
    maintenance: bool = True
    seo: SeoOptionsIn = Field(default_factory=SeoOptionsIn)
    discovery: Optional[DiscoveryIn] = None


class RunIn(BaseModel):
    requirement: str = Field(min_length=1, max_length=6000)
    project_name: str = Field(default="", max_length=60)
    theme: Literal["light", "dark"] = "light"
    options: RunOptionsIn = Field(default_factory=RunOptionsIn)


class RetryIn(BaseModel):
    requirement: Optional[str] = Field(default=None, max_length=6000)


@bossAPI.get("/workflow")
def describe():
    return {
        "states": list(workflow.STATES), "transitions": {k: sorted(v) for k, v in workflow.TRANSITIONS.items()},
        "agents": {
            "bolt": "The Boss (Agent 0): plans, delegates, runs the quality gate, routes fixes to the responsible agent, authorises releases, reports — and fixes live apps in Maintenance.io.",
            "blueprint": "Architecture, data model, API contract, pages — produces the plan; never deploys.",
            "backend": "APIs, Prisma schema, auth — writes within the backend scope.",
            "frontend": "UI component — writes within the frontend scope.",
            "deployer": "Builds, validates and health-checks releases; the only path to production; rolls back.",
            "maintenance": "Remy monitors and diagnoses the live app; fixes come back to Bolt.",
        },
        "retry_limit": workflow._retry_limit(),
        "stages": [{"id": sid, "label": label, "owner": owner, "mandatory": m, "depends_on": stages.DEPENDS[sid]} for sid, label, owner, m in stages.STAGES],
        "gate_states": list(stages.STATES), "gate_transitions": {k: sorted(v) for k, v in stages.TRANSITIONS.items()},
        "allowed_tools": delivery.ALLOWED_TOOLS,
    }


@bossAPI.post("/runs")
@limiter.limit("6/minute")
def start_run(request: Request, body: RunIn, user: CurrentUser):
    return workflow.create(_user(user), body.requirement, body.project_name, body.theme, body.options.model_dump())


@bossAPI.get("/runs")
def runs(user: CurrentUser):
    return {"runs": workflow.list_runs(str(_user(user)["uid"]))}


@bossAPI.get("/runs/{run_id}")
def run_detail(run_id: str, user: CurrentUser):
    return workflow.public(workflow.get(run_id, str(_user(user)["uid"])))


@bossAPI.get("/runs/{run_id}/state")
def run_state(run_id: str, user: CurrentUser):
    return delivery.project_state(workflow.get(run_id, str(_user(user)["uid"])))


@bossAPI.get("/runs/{run_id}/stages")
def run_stages(run_id: str, user: CurrentUser):
    workflow.get(run_id, str(_user(user)["uid"]))
    return {"stages": stages.snapshot(run_id)}


@bossAPI.get("/runs/{run_id}/reviews")
def run_reviews(run_id: str, user: CurrentUser, stage: Optional[str] = None):
    workflow.get(run_id, str(_user(user)["uid"]))
    return {"reviews": stages.reviews(run_id, stage)}


@bossAPI.post("/runs/{run_id}/approve-release")
@limiter.limit("6/minute")
def approve(request: Request, run_id: str, user: CurrentUser):
    return workflow.approve_release(_user(user), run_id)


@bossAPI.post("/runs/{run_id}/keep-preview")
def keep(run_id: str, user: CurrentUser):
    return workflow.keep_preview(_user(user), run_id)


@bossAPI.post("/runs/{run_id}/retry")
def retry(run_id: str, body: RetryIn, user: CurrentUser):
    return workflow.retry(_user(user), run_id, body.requirement)


@bossAPI.post("/runs/{run_id}/cancel")
def cancel(run_id: str, user: CurrentUser):
    return workflow.cancel(_user(user), run_id)


def install(app: FastAPI, resume: bool = True) -> None:
    import threading

    from app.models import pipeline as _boss_tables  # noqa: F401 — boss tables (aliased: `import app.…` would shadow the app argument)

    @app.exception_handler(workflow.BossError)
    async def _boss_error(request: Request, exc: workflow.BossError):
        return JSONResponse({"error": {"code": exc.code, "message": exc.message}}, status_code=exc.status)

    @app.exception_handler(stages.GateError)
    async def _gate_error(request: Request, exc: stages.GateError):
        return JSONResponse({"error": {"code": exc.code, "message": exc.message}}, status_code=exc.status)

    app.include_router(bossAPI)
    # In inline mode this process also resumes runs whose driver died: once
    # shortly after start-up, then every RECOVER_EVERY_S. In external mode the
    # Boss workers do it (python -m app.agents.boss.worker).
    if resume and workflow.worker_mode() != "external":
        t = threading.Timer(5.0, _recover)
        t.daemon = True
        t.start()
        threading.Thread(target=workflow.housekeeping, args=(threading.Event(),), name="boss-housekeeping", daemon=True).start()


def _recover() -> None:
    try:
        workflow.recover()
    except Exception:  # noqa: BLE001
        pass
