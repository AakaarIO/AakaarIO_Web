# app/workers/jobs.py
# Asynchronous job execution for long-running work (Boss pipeline, Deploy).
#
#   enqueue(job_id)   -> Celery (CELERY_BROKER_URL set) or an in-process task
#   run_job(job_id)   -> the worker body; idempotent and safe to redeliver
#
# Celery runs with acks_late + prefetch 1, so a worker that dies mid-job has
# the job redelivered. A RUNNING row older than JOB_STALE_AFTER is treated as
# abandoned and may be claimed again; anything younger is skipped, so a
# duplicate delivery never runs a job twice at the same time.

import asyncio
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable
from uuid import UUID

from sqlalchemy import or_, update
from sqlmodel import Session, select

from app.core.config import CELERY_BROKER_URL
from app.models import engine
from app.models.pipeline import JobStatus, PipelineJob

log = logging.getLogger("aakaario.jobs")

JOB_STALE_AFTER = timedelta(minutes=20)
MAX_INPROCESS_JOBS = 4

JobHandler = Callable[[PipelineJob], Awaitable[dict[str, Any]]]
_handlers: dict[str, JobHandler] = {}
_inprocess: set[asyncio.Task] = set()
_slots: asyncio.Semaphore | None = None


class JobFailed(Exception):
    """Raised by a handler with a message that is safe to show the user."""


def register_handler(kind: str, handler: JobHandler) -> None:
    _handlers[kind] = handler


def _now() -> datetime:
    return datetime.now(timezone.utc)


def create_job(*, kind: str, user_id: str, project_id: str, request: dict) -> PipelineJob:
    job = PipelineJob(kind=kind, user_id=str(user_id), project_id=str(project_id), request=request)
    with Session(engine) as session:
        session.add(job)
        session.commit()
        session.refresh(job)
    return job


def get_job(job_id: str) -> PipelineJob | None:
    try:
        key = UUID(str(job_id))
    except ValueError:
        return None
    with Session(engine) as session:
        return session.get(PipelineJob, key)


def enqueue(job: PipelineJob) -> None:
    if CELERY_BROKER_URL:
        from app.workers.celery_app import run_job_task

        run_job_task.apply_async(args=[str(job.job_id)], queue=f"aakaario.{job.kind}")
        return

    # Single-process fallback (local dev/tests). Bounded so a burst of
    # requests cannot start unbounded concurrent LLM runs in the web process.
    global _slots
    if _slots is None:
        _slots = asyncio.Semaphore(MAX_INPROCESS_JOBS)

    async def _bounded():
        assert _slots is not None
        async with _slots:
            await run_job(str(job.job_id))

    task = asyncio.get_running_loop().create_task(_bounded())
    _inprocess.add(task)
    task.add_done_callback(_inprocess.discard)


def _claim(job_id: UUID) -> PipelineJob | None:
    """QUEUED (or stale RUNNING) -> RUNNING, atomically. None if someone else has it."""
    stale = _now() - JOB_STALE_AFTER
    with Session(engine) as session:
        result = session.execute(
            update(PipelineJob)
            .where(PipelineJob.job_id == job_id)
            .where(or_(
                PipelineJob.status == JobStatus.QUEUED.value,
                (PipelineJob.status == JobStatus.RUNNING.value) & (PipelineJob.started_at < stale),
            ))
            .values(status=JobStatus.RUNNING.value, started_at=_now(),
                    attempts=PipelineJob.attempts + 1)
        )
        session.commit()
        if result.rowcount == 0:
            return None
        return session.get(PipelineJob, job_id)


def _finish(job_id: UUID, *, status: JobStatus, result: dict | None = None, error: str | None = None) -> None:
    with Session(engine) as session:
        job = session.get(PipelineJob, job_id)
        if job is None:
            return
        job.status = status.value
        job.result = result
        job.error = error
        job.finished_at = _now()
        session.add(job)
        session.commit()


async def run_job(job_id: str) -> None:
    key = UUID(str(job_id))
    job = _claim(key)
    if job is None:
        log.info("job %s already claimed or finished; skipping", job_id)
        return

    handler = _handlers.get(job.kind)
    if handler is None:
        _finish(key, status=JobStatus.FAILED, error=f"No handler for job kind {job.kind!r}")
        return

    try:
        result = await handler(job)
    except JobFailed as e:
        log.warning("job %s failed: %s", job_id, e)
        _finish(key, status=JobStatus.FAILED, error=str(e))
        await _on_failure(job)
    except Exception as e:  # noqa: BLE001
        log.exception("job %s crashed: %s", job_id, e)
        _finish(key, status=JobStatus.FAILED, error="The job failed unexpectedly. Credits were refunded.")
        await _on_failure(job)
    else:
        _finish(key, status=JobStatus.SUCCEEDED, result=result)


async def _on_failure(job: PipelineJob) -> None:
    from app.services.credits import refund

    reason = job.request.get("charged")
    if reason:
        try:
            refund(job.user_id, reason, ref=str(job.job_id))
        except Exception as e:  # noqa: BLE001
            log.error("refund for job %s failed: %s", job.job_id, e)


def list_jobs(user_id: str, *, kind: str | None = None, limit: int = 20) -> list[PipelineJob]:
    with Session(engine) as session:
        stmt = select(PipelineJob).where(PipelineJob.user_id == str(user_id))
        if kind:
            stmt = stmt.where(PipelineJob.kind == kind)
        stmt = stmt.order_by(PipelineJob.created_at.desc()).limit(limit)  # type: ignore[union-attr]
        return list(session.exec(stmt))


def job_view(job: PipelineJob) -> dict[str, Any]:
    return {
        "job_id": str(job.job_id),
        "kind": job.kind,
        "project_id": job.project_id,
        "status": job.status,
        "result": job.result,
        "error": job.error,
        "created_at": job.created_at.isoformat() if job.created_at else None,
        "started_at": job.started_at.isoformat() if job.started_at else None,
        "finished_at": job.finished_at.isoformat() if job.finished_at else None,
    }


__all__ = ["JobFailed", "create_job", "enqueue", "get_job", "job_view", "list_jobs",
           "register_handler", "run_job"]
