# app/agents/boss/api.py
#
# HTTP surface for the Boss workflow (/api/v1/app/boss). Signed-in only; a
# user sees and acts on their own runs. Production releases need the user's
# explicit approval (unless BOSS_AUTO_PROMOTE is set by the operator).
#
#   POST /runs                    start a run from a request
#   GET  /runs · /runs/{id}       progress, plan, agent results, gate, release
#   POST /runs/{id}/approve-release · /keep-preview · /retry · /cancel
#   GET  /workflow                the states, transitions and agent roles

from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.core.config import limiter
from app.core.deps import CurrentUser

from . import workflow

bossAPI = APIRouter(prefix="/api/v1/app/boss", tags=["Boss Agent workflow"])


def _user(user) -> dict:
    return user if isinstance(user, dict) else {"uid": getattr(user, "uid", None), "email": getattr(user, "email", "")}


class RunIn(BaseModel):
    requirement: str = Field(min_length=1, max_length=6000)
    project_name: str = Field(default="", max_length=60)
    theme: Literal["light", "dark"] = "light"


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
            "maintenance": "Miso monitors and diagnoses the live app; fixes come back to Bolt.",
        },
        "retry_limit": workflow._retry_limit(),
    }


@bossAPI.post("/runs")
@limiter.limit("6/minute")
def start_run(request: Request, body: RunIn, user: CurrentUser):
    return workflow.create(_user(user), body.requirement, body.project_name, body.theme)


@bossAPI.get("/runs")
def runs(user: CurrentUser):
    return {"runs": workflow.list_runs(str(_user(user)["uid"]))}


@bossAPI.get("/runs/{run_id}")
def run_detail(run_id: str, user: CurrentUser):
    return workflow.public(workflow.get(run_id, str(_user(user)["uid"])))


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

    app.include_router(bossAPI)
    if resume:  # pick up runs whose worker died with the previous process
        t = threading.Timer(5.0, _recover)
        t.daemon = True
        t.start()


def _recover() -> None:
    try:
        workflow.recover()
    except Exception:  # noqa: BLE001
        pass
