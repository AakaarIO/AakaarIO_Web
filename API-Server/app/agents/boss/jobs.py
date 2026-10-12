# app/agents/boss/jobs.py
# Job handler: one full Boss pipeline run (Blueprint -> Backend ‖ Frontend
# [-> Deploy]) executed by a worker, never inside the HTTP request.

from app.agents.blueprint.schemas import PlanConstraints
from app.core.llm.provider import LLMError
from app.models.pipeline import PipelineJob
from app.workers.jobs import JobFailed, register_handler


async def run_pipeline_job(job: PipelineJob) -> dict:
    from app.agents.boss.orchestrator import boss
    from app.core.context import current_project_id, current_user_id

    current_user_id.set(job.user_id)
    current_project_id.set(job.project_id)
    try:
        return await boss.run(
            job.request["requirement"],
            user_id=job.user_id,
            project_id=job.project_id,
            plan_config=PlanConstraints(),
        )
    except LLMError:
        raise JobFailed("The AI model is unavailable right now. Credits were refunded; please retry.")
    except RuntimeError:
        raise JobFailed("The blueprint could not pass its quality checks and was escalated for review.")


register_handler("pipeline", run_pipeline_job)
