# app/api/agents.py
# HTTP surface for the agent pipeline. Every route requires a verified account
# (P1/S2): runs are attributed to the real uid, never a shared "api-user".
#
#   POST /api/v1/app/agents/blueprint        -> Agent 1 alone (blueprint only)
#   POST /api/v1/app/agents/pipeline         -> 202 + job; Boss runs 1 -> (2 ‖ 3) [-> 5]
#   GET  /api/v1/app/agents/jobs             -> the caller's recent jobs
#   GET  /api/v1/app/agents/jobs/{job_id}    -> one job (owner only)
#   GET  /api/v1/app/agents/status           -> which agents are wired
#   GET  /api/v1/app/agents/tasks/{id}       -> task state + audit trail (owner only)

import logging
from uuid import UUID, uuid4

from fastapi import Request
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from sqlmodel import Session, select

import app.agents.boss.jobs  # noqa: F401 - registers the "pipeline" job handler
from app.agents.blueprint.agent import run_blueprint_agent
from app.agents.blueprint.schemas import RelationshipError
from app.agents.boss.blueprint_checks import run_blueprint_checks
from app.agents.boss.task_decomposer import INCLUDE_DEPLOY
from app.core.config import limiter, user_or_ip
from app.core.deps import CurrentUser
from app.core.llm.provider import LLMError
from app.forms.design import BlueprintRequest, PipelineRequest
from app.models import engine
from app.models.pipeline import GenerationTask
from app.services.audit_service import audit
from app.services.credits import charge, credit_charge
from app.workers.jobs import create_job, enqueue, get_job, job_view, list_jobs

from . import agentsAPI

log = logging.getLogger("aakaario.api.agents")

NOT_FOUND = JSONResponse(status_code=404, content={"error": "not found"})


@agentsAPI.post("/blueprint")
@limiter.limit("10/minute", key_func=user_or_ip)
async def generate_blueprint(request: Request, body: BlueprintRequest, current: CurrentUser):
    """Agent 1 on its own — natural language in, validated blueprint out."""
    project_id = str(body.project_id) if body.project_id else str(uuid4())
    task_id = str(uuid4())

    with credit_charge(current["uid"], "blueprint", ref=project_id) as billing:
        try:
            blueprint, artifact_key = await run_blueprint_agent(
                body.requirement, project_id=project_id, task_id=task_id,
                user_id=current["uid"],
            )
        except RelationshipError as e:
            billing.refund()
            return JSONResponse(status_code=422, content={
                "error": "Invalid entity relationships", "detail": str(e)})
        except ValidationError as e:
            billing.refund()
            return JSONResponse(status_code=422, content={
                "error": "Blueprint failed schema validation",
                "detail": e.errors(include_url=False, include_input=False)})
        except LLMError as e:
            log.error("blueprint agent: model unavailable: %s", e)
            billing.refund()
            return JSONResponse(status_code=503, content={"error": "Model unavailable, please retry"})

    checks = run_blueprint_checks(blueprint, body.requirement,
                                  task_id=task_id, project_id=project_id)

    return JSONResponse(status_code=200, content={
        "project_id": project_id,
        "task_id": task_id,
        "artifact_key": artifact_key,
        "blueprint": blueprint.model_dump(mode="json"),
        "checks": [c.model_dump(mode="json") for c in checks],
        "approved": not any(c.is_blocking_failure for c in checks),
    })


@agentsAPI.post("/pipeline", status_code=202)
@limiter.limit("5/minute", key_func=user_or_ip)
async def run_pipeline(request: Request, body: PipelineRequest, current: CurrentUser):
    """
    Queue a full Boss run and return immediately. A pipeline takes minutes of
    LLM time; holding the HTTP request open for that would pin a web worker per
    user and make the API fall over long before 1M users. Poll the job URL.
    """
    project_id = str(body.project_id) if body.project_id else str(uuid4())
    charge(current["uid"], "pipeline", ref=project_id)
    job = create_job(kind="pipeline", user_id=current["uid"], project_id=project_id,
                     request={"requirement": body.requirement, "theme": body.theme,
                              "charged": "pipeline"})
    enqueue(job)
    return JSONResponse(status_code=202, content={
        **job_view(job),
        "status_url": f"/api/v1/app/agents/jobs/{job.job_id}",
    })


@agentsAPI.get("/jobs")
def my_jobs(current: CurrentUser, kind: str | None = None):
    return {"jobs": [job_view(j) for j in list_jobs(current["uid"], kind=kind)]}


@agentsAPI.get("/jobs/{job_id}")
def job_detail(job_id: str, current: CurrentUser):
    job = get_job(job_id)
    # 404 (not 403) for someone else's job: do not confirm that it exists.
    if job is None or job.user_id != current["uid"]:
        return NOT_FOUND
    return job_view(job)


@agentsAPI.get("/status")
def agent_status():
    """Which agents are wired and reachable."""
    from app.agents.boss.agent_dispatcher import _runners
    from datetime import timedelta

    from app.agents.deploy.engine import deploy_configured
    from app.deployer.models import WorkerHeartbeat, now
    from app.deployer.settings import Settings

    docker_settings = Settings.load()
    with Session(engine) as session:
        worker = session.get(WorkerHeartbeat, "docker")
        docker_ready = bool(docker_settings.enabled and docker_settings.domain
                            and worker and worker.checked_at > now() - timedelta(seconds=90))
    return JSONResponse(status_code=200, content={
        "status": "ok",
        "agents": {
            "0_boss": {"ready": True, "role": "orchestrator + quality gate"},
            "1_blueprint": {"ready": 1 in _runners, "role": "system specification"},
            "2_backend": {"ready": 2 in _runners, "role": "API + data layer"},
            "3_frontend": {"ready": 3 in _runners, "role": "UI layer"},
            "4_connect": {"ready": True, "role": "assembles FE + BE into one deployable bundle"},
            "5_deploy": {"ready": deploy_configured() or docker_ready,
                         "providers": {
                             "aws": {"ready": deploy_configured(), "endpoint": "/api/v1/app/deploy",
                                     "role": "ECR + ECS Fargate + ALB + Route 53 + ACM (scales out)"},
                             "docker": {"ready": docker_ready, "endpoint": "/api/v1/app/deployer",
                                        "role": "single sandboxed (gVisor) host; one worker"},
                         },
                         "in_pipeline": INCLUDE_DEPLOY},
            "6_maintenance": {"ready": True, "role": "health monitoring + Orion CRM (ORION plans)"},
        },
        "quality_gate": {
            "blueprint_checks": ["Completeness", "Consistency", "Feasibility", "FormatValidity"],
            "full_8_check_gate": "pending — arrives with each downstream agent",
        },
    })


@agentsAPI.get("/tasks/{task_id}")
def task_detail(task_id: str, current: CurrentUser):
    """Task row plus its ordered audit trail. Owner only (S2)."""
    try:
        key = UUID(task_id)
    except ValueError:
        return JSONResponse(status_code=400, content={"error": "task_id must be a UUID"})

    with Session(engine) as session:
        task = session.exec(
            select(GenerationTask).where(GenerationTask.task_id == key)
        ).first()

    if task is None or task.user_id != current["uid"]:
        return NOT_FOUND

    events = audit.for_task(task_id)
    return JSONResponse(status_code=200, content={
        "task": task.model_dump(mode="json"),
        "audit_trail": [
            {"sequence": e.sequence, "event_type": e.event_type,
             "created_at": e.created_at.isoformat(), "payload": e.payload}
            for e in events
        ],
    })
