"""
Design / generation API routes.
POST /api/generate  — triggers Blueprint Agent via Celery, returns task_id immediately
GET  /api/status/{task_id}  — SSE stream of real-time agent state updates
GET  /api/blueprint/{task_id} — returns full BlueprintJSON when APPROVED
"""
from __future__ import annotations

import asyncio
import json
import uuid
from datetime import datetime

from fastapi import Request
from fastapi.responses import JSONResponse, StreamingResponse

from app.core.jwt_utilities import verify_token
from app.agents.celery_tasks import generate_blueprint
from app.ai.schemas import AgentTaskMessage, AgentState
from app.ai.context_store import context_store
from app.models import SessionDep, create_project, create_generation_job, update_job_state
from app.models.project import Project, GenerationJob
from app.forms.design import DesignGenRequest

from . import designAPI
from app.core.config import limiter
from app.core.jwt_utilities import verify_token


# ─────────────────────────────────────────────────────────────────
# POST /api/v1/app/design/generate
# ─────────────────────────────────────────────────────────────────

@designAPI.post("/generate")
async def generate_designs(request: Request, body: DesignGenRequest, session: SessionDep):
    """
    Accept a natural-language prompt, create a Project + GenerationJob,
    kick off the Blueprint Agent in the background, and immediately return
    a task_id so the client can open the SSE stream.
    """
    # ── Auth ──────────────────────────────────────────────────────
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        return JSONResponse(status_code=401, content={"message": "Unauthorized: Missing Bearer token"})

    token = auth_header.split(" ")[1]
    try:
        payload = verify_token(token)
        if payload is None:
            raise ValueError("Invalid token")
    except Exception:
        return JSONResponse(status_code=401, content={"message": "Unauthorized: Invalid token"})

    user_id: str = payload.get("uid", "")

    # ── Create Project record ─────────────────────────────────────
    project = Project(
        owner_uid=user_id,
        name=body.prompt[:80],          # First 80 chars as default name
        description=body.prompt,
        state="PROCESSING",
    )
    stat, project_id_or_err = create_project(project, session)
    if stat != 200:
        return JSONResponse(status_code=500, content={"message": f"DB error: {project_id_or_err}"})

    project_id: str = project_id_or_err

    # ── Create GenerationJob record ───────────────────────────────
    task_id = str(uuid.uuid4())
    job = GenerationJob(task_id=task_id, project_id=project_id, agent_id=1, state="PENDING")
    create_generation_job(job, session)

    # ── Prime SSE state ───────────────────────────────────────────
    await context_store.set_job_state(task_id, "PENDING", "Job queued in Celery…")

    # ── Build AgentTaskMessage ────────────────────────────────────
    task_msg = AgentTaskMessage(
        task_id=task_id,
        agent_id=1,
        project_id=project_id,
        user_id=user_id,
        context={"user_description": body.prompt, "context": body.context},
    )

    # ── Dispatch to Celery worker (async - returns immediately) ─────
    # Serialize Pydantic model to dict for Celery
    celery_task = generate_blueprint.delay(task_msg.model_dump())
    
    # Store Celery task_id mapping for status tracking
    await context_store.set_task_context(task_id, {
        "celery_task_id": celery_task.id,
        "project_id": project_id,
        "user_id": user_id,
    })

    return JSONResponse(status_code=202, content={
        "task_id":      task_id,
        "project_id":   project_id,
        "celery_task_id": celery_task.id,
        "status_url":   f"/api/status/{task_id}",
        "blueprint_url": f"/api/blueprint/{task_id}",
        "message":      "Blueprint generation queued. Connect to status_url for live updates.",
    })


# ─────────────────────────────────────────────────────────────────
# GET /api/status/{task_id} — SSE stream
# ─────────────────────────────────────────────────────────────────

@designAPI.get("/status/{task_id}")
async def generation_status(request: Request, task_id: str):
    # Auth check
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        return JSONResponse(status_code=401, content={"message": "Unauthorized"})
    token = auth_header.split(" ")[1]
    if not verify_token(token):
        return JSONResponse(status_code=401, content={"message": "Invalid token"})
    """
    Server-Sent Events (SSE) stream.
    Client receives state updates in real time until APPROVED / FAILED / ESCALATED.
    Polls Redis every 2 seconds.

    Frontend usage:
        const es = new EventSource(`/api/v1/app/design/status/${taskId}`, {withCredentials: true});
        es.onmessage = ({data}) => { const {state, message} = JSON.parse(data); ... };
    """
    async def event_stream():
        terminal_states = {AgentState.APPROVED.value, AgentState.FAILED.value, AgentState.ESCALATED.value}
        seen_state: str | None = None
        timeout = 300   # 5 min max

        for _ in range(timeout // 2):
            if await request.is_disconnected():
                break

            job_data = await context_store.get_job_state(task_id)
            if job_data:
                state   = job_data.get("state", "PENDING")
                message = job_data.get("message", "")

                # Only emit when state changes (avoid noise)
                if state != seen_state:
                    seen_state = state
                    payload = json.dumps({"state": state, "message": message, "task_id": task_id})
                    yield f"data: {payload}\n\n"

                if state in terminal_states:
                    yield f"data: {json.dumps({'state': state, 'done': True})}\n\n"
                    break
            else:
                yield f"data: {json.dumps({'state': 'PENDING', 'message': 'Waiting…'})}\n\n"

            await asyncio.sleep(2)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control":  "no-cache",
            "X-Accel-Buffering": "no",   # disables nginx buffering
        },
    )


# ─────────────────────────────────────────────────────────────────
# GET /api/design/blueprint/{task_id} — fetch result
# ─────────────────────────────────────────────────────────────────

@designAPI.get("/blueprint/{task_id}")
async def get_blueprint(request: Request, task_id: str, session: SessionDep):
    """Returns the full BlueprintJSON when generation is APPROVED."""
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        return JSONResponse(status_code=401, content={"message": "Unauthorized"})

    token = auth_header.split(" ")[1]
    payload = verify_token(token)
    if not payload:
        return JSONResponse(status_code=401, content={"message": "Invalid token"})

    job = session.get(GenerationJob, task_id)
    if not job:
        return JSONResponse(status_code=404, content={"message": "Task not found"})

    if job.state != AgentState.APPROVED.value:
        return JSONResponse(status_code=202, content={
            "state":   job.state,
            "message": "Blueprint not ready yet. Check /status endpoint.",
        })

    project = session.get(Project, job.project_id)
    if not project or not project.blueprint_json:
        return JSONResponse(status_code=404, content={"message": "Blueprint data not found"})

    return JSONResponse(status_code=200, content={
        "state":     job.state,
        "blueprint": json.loads(project.blueprint_json),
        "task_id":   task_id,
        "project_id": job.project_id,
    })


# ── Feedback ──────────────────────────────────────────────────────
@designAPI.post("/feedback")
@limiter.limit("5/minute")
async def submit_feedback(request: Request, session: SessionDep):
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        return JSONResponse(status_code=401, content={"message": "Unauthorized"})

    payload = verify_token(auth_header.split(" ")[1])
    if not payload:
        return JSONResponse(status_code=401, content={"message": "Invalid token"})

    body = await request.json()
    message = body.get("message", "")
    rating = body.get("rating", 0)

    if not message:
        return JSONResponse(status_code=400, content={"message": "Feedback message required"})

    # TODO: Save to DB or send to email when feedback table is ready
    print(f"Feedback from {payload['email']}: {rating}/5 — {message}")

    return JSONResponse(status_code=200, content={"message": "Feedback submitted successfully"})