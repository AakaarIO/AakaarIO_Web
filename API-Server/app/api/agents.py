# app/api/agents.py
# HTTP surface for the agent pipeline.
#
#   POST /api/v1/app/agents/blueprint  -> Agent 1 alone (blueprint only)
#   POST /api/v1/app/agents/pipeline   -> Agent 0 orchestrates 1 -> (2 ‖ 3)
#   GET  /api/v1/app/agents/status     -> which agents are wired
#   GET  /api/v1/app/agents/tasks/{id} -> task state + audit trail

import logging
from uuid import uuid4

from fastapi.responses import JSONResponse
from pydantic import ValidationError
from sqlmodel import Session, select

from app.agents.blueprint.agent import run_blueprint_agent
from app.agents.blueprint.schemas import PlanConstraints, RelationshipError
from app.agents.boss.blueprint_checks import run_blueprint_checks
from app.agents.boss.orchestrator import boss
from app.agents.boss.task_decomposer import INCLUDE_DEPLOY
from app.core.llm.provider import LLMError
from app.forms.design import BlueprintRequest, PipelineRequest
from app.models import engine
from app.models.pipeline import GenerationTask
from app.services.audit_service import audit
from app.core.ai_guard import AIUser
from app.ace.guard import metered
from app.core.deps import CurrentUser

from . import agentsAPI

log = logging.getLogger("aakaario.api.agents")


@agentsAPI.post("/blueprint")
@metered("agents.blueprint", prompt=lambda kw: kw["body"].requirement, project=lambda kw: kw["body"].project_id and str(kw["body"].project_id))
async def generate_blueprint(body: BlueprintRequest, user: AIUser):
    """Agent 1 on its own — natural language in, validated blueprint out."""
    project_id = str(body.project_id) if body.project_id else str(uuid4())
    task_id = str(uuid4())

    try:
        blueprint, artifact_key = await run_blueprint_agent(
            body.requirement, project_id=project_id, task_id=task_id,
        )
    except RelationshipError as e:
        return JSONResponse(status_code=422, content={
            "error": "Invalid entity relationships", "detail": str(e)})
    except ValidationError as e:
        return JSONResponse(status_code=422, content={
            "error": "Blueprint failed schema validation", "detail": e.errors()})
    except LLMError as e:
        return JSONResponse(status_code=503, content={
            "error": "Model unavailable", "detail": str(e)})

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


@agentsAPI.post("/pipeline")
@metered("agents.pipeline", prompt=lambda kw: kw["body"].requirement, project=lambda kw: kw["body"].project_id and str(kw["body"].project_id))
async def run_pipeline(body: PipelineRequest, user: AIUser):
    """Agent 0 — decompose, run Blueprint with review/retry, then 2 and 3 in parallel."""
    try:
        result = await boss.run(
            body.requirement,
            user_id=str(user["uid"]),
            project_id=str(body.project_id) if body.project_id else None,
            plan_config=PlanConstraints(),
        )
    except LLMError as e:
        return JSONResponse(status_code=503, content={
            "error": "Model unavailable", "detail": str(e)})
    except RuntimeError as e:
        return JSONResponse(status_code=422, content={
            "error": "Pipeline escalated", "detail": str(e)})

    return JSONResponse(status_code=200, content=result)


@agentsAPI.get("/status")
def agent_status():
    """Which agents are wired and reachable."""
    from app.agents.boss.agent_dispatcher import _runners
    from datetime import timedelta
    from app.deployer.models import WorkerHeartbeat, now
    from app.deployer.settings import Settings
    deployment_settings = Settings.load()
    with Session(engine) as session:
        worker = session.get(WorkerHeartbeat, "docker")
        deploy_ready = bool(deployment_settings.enabled and deployment_settings.domain
                            and worker and worker.checked_at > now() - timedelta(seconds=90))
    return JSONResponse(status_code=200, content={
        "status": "ok",
        "agents": {
            "0_boss": {"ready": True, "role": "orchestrator + quality gate"},
            "1_blueprint": {"ready": 1 in _runners, "role": "system specification"},
            "2_backend": {"ready": 2 in _runners, "role": "API + data layer"},
            "3_frontend": {"ready": 3 in _runners, "role": "UI layer"},
            "4_deploy": {"ready": deploy_ready, "role": "authenticated deployment API",
                         "endpoint": "/api/v1/app/deployer", "capabilities_endpoint": "/api/v1/app/deployer/capabilities",
                         "automatic_generation_deploy": False,
                         "note": "Requires an authenticated application owner and a configured deployment worker"},
        },
        "quality_gate": {
            "blueprint_checks": ["Completeness", "Consistency", "Feasibility", "FormatValidity"],
            "full_8_check_gate": "pending — arrives with each downstream agent",
        },
    })


@agentsAPI.get("/tasks/{task_id}")
def task_detail(task_id: str, user: CurrentUser):
    """Task row plus its ordered audit trail."""
    from uuid import UUID
    try:
        uid = UUID(task_id)
    except ValueError:
        return JSONResponse(status_code=400, content={"error": "task_id must be a UUID"})

    with Session(engine) as session:
        task = session.exec(
            select(GenerationTask).where(GenerationTask.task_id == uid)
        ).first()

    # Owner only (F10); someone else's task reads as missing, not forbidden.
    if task is None or str(task.user_id) != str(user["uid"]):
        return JSONResponse(status_code=404, content={"error": "task not found"})

    events = audit.for_task(task_id)
    return JSONResponse(status_code=200, content={
        "task": task.model_dump(mode="json"),
        "audit_trail": [
            {"sequence": e.sequence, "event_type": e.event_type,
             "created_at": e.created_at.isoformat(), "payload": e.payload}
            for e in events
        ],
    })
