# app/api/deploy.py
# Agent 5 (Deploy) HTTP surface. Every route is authenticated and owner-scoped.
#
#   POST   /api/v1/app/deploy                -> 202: bundle (Agent 4) + queue the AWS deploy
#   GET    /api/v1/app/deploy                -> the caller's apps
#   GET    /api/v1/app/deploy/{id}           -> one app with step-by-step progress
#   DELETE /api/v1/app/deploy/{id}           -> tear the app down

import logging
from typing import Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

import app.agents.deploy.jobs  # noqa: F401 - registers the "deploy" job handler
from app.agents.deploy.engine import (
    BundleError, deploy_configured, deployment_view, destroy_deployment, get_deployment,
    list_deployments, prepare_deployment,
)
from app.core.config import limiter, user_or_ip
from app.core.deps import CurrentUser
from app.services.credits import charge
from app.workers.jobs import create_job, enqueue, job_view

log = logging.getLogger("aakaario.api.deploy")

deployAPI = APIRouter(prefix="/api/v1/app/deploy", tags=["Deploy Agent (Agent 5)"])


class DeployFile(BaseModel):
    path: str = Field(min_length=1, max_length=300)
    content: str = Field(max_length=2 * 1024 * 1024)


class DeployRequest(BaseModel):
    project_id: str = Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    app_name: str = Field(min_length=1, max_length=120)
    files: list[DeployFile] = Field(min_length=1, max_length=2000)
    env: Optional[dict[str, str]] = None


def _owned(dep_id: str, uid: str):
    dep = get_deployment(dep_id)
    if dep is None or dep.user_id != uid:
        raise HTTPException(status_code=404, detail="Not found")
    return dep


@deployAPI.post("", status_code=202)
@limiter.limit("5/minute", key_func=user_or_ip)
async def deploy(request: Request, body: DeployRequest, current: CurrentUser):
    try:
        dep, bundle = await run_in_threadpool(
            prepare_deployment, user_id=current["uid"], project_id=body.project_id,
            app_name=body.app_name, files=[f.model_dump() for f in body.files], env=body.env)
    except BundleError as e:
        return JSONResponse(status_code=400, content={"error": str(e)})

    charge(current["uid"], "deploy", ref=str(dep.id))
    job = create_job(kind="deploy", user_id=current["uid"], project_id=body.project_id,
                     request={"deployment_id": str(dep.id), "charged": "deploy"})
    enqueue(job)
    return JSONResponse(status_code=202, content={
        "deployment": deployment_view(dep),
        "job": job_view(job),
        "aws_configured": deploy_configured(),
        "connect_notes": bundle.notes,
        "status_url": f"/api/v1/app/deploy/{dep.id}",
    })


@deployAPI.get("")
def my_deployments(current: CurrentUser):
    return {"deployments": [deployment_view(d) for d in list_deployments(current["uid"])],
            "aws_configured": deploy_configured()}


@deployAPI.get("/{dep_id}")
def deployment_detail(dep_id: str, current: CurrentUser):
    return deployment_view(_owned(dep_id, current["uid"]))


@deployAPI.delete("/{dep_id}")
async def delete_deployment(dep_id: str, current: CurrentUser):
    dep = _owned(dep_id, current["uid"])
    await run_in_threadpool(destroy_deployment, str(dep.id))
    return {"status": "deleted"}
