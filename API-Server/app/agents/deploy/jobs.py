# app/agents/deploy/jobs.py
# Job handler: one deployment, run by a worker (Celery queue aakaario.deploy).

from app.models.pipeline import PipelineJob
from app.workers.jobs import JobFailed, register_handler

from .aws import DeployStepError
from .engine import run_deployment


async def run_deploy_job(job: PipelineJob) -> dict:
    from app.core.context import current_project_id, current_user_id

    current_user_id.set(job.user_id)
    current_project_id.set(job.project_id)
    try:
        return await run_deployment(job.request["deployment_id"])
    except DeployStepError as e:
        raise JobFailed(str(e))


register_handler("deploy", run_deploy_job)
