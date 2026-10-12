# app/workers/celery_app.py
# The Celery worker for AakaarIO's long-running jobs and the outbox relay.
#
#   celery -A app.workers.celery_app worker -Q aakaario.pipeline,aakaario.deploy -c 4
#   celery -A app.workers.celery_app worker -Q aakaario.ops -c 2      # relay, health, prune
#   celery -A app.workers.celery_app beat           # relay + housekeeping schedule
#
# The broker URL comes from CELERY_BROKER_URL (P7) — use a dedicated Redis DB
# index or instance, never Orion's.

import asyncio
import random

from celery import Celery

from app.core.config import CELERY_BROKER_URL

celery_app = Celery("aakaario", broker=CELERY_BROKER_URL or "memory://")
celery_app.conf.update(
    task_acks_late=True,               # redeliver if a worker dies mid-job
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,      # one long job at a time per process slot
    task_default_queue="aakaario.pipeline",
    task_time_limit=60 * 30,
    task_soft_time_limit=60 * 25,
    broker_transport_options={"visibility_timeout": 60 * 35},
    broker_connection_retry_on_startup=True,
    worker_hijack_root_logger=False,
    # Short, frequent ops tasks get their own queue so they never wait behind
    # a multi-minute pipeline run.
    task_routes={
        "aakaario.relay_outbox": {"queue": "aakaario.ops"},
        "aakaario.prune_outbox": {"queue": "aakaario.ops"},
        "aakaario.check_app_health": {"queue": "aakaario.ops"},
    },
    beat_schedule={
        # Jittered inside the task; the schedule is only the heartbeat.
        "outbox-relay": {"task": "aakaario.relay_outbox", "schedule": 2.0},
        "outbox-prune": {"task": "aakaario.prune_outbox", "schedule": 3600.0},
        "maintenance-health": {"task": "aakaario.check_app_health", "schedule": 60.0},
    },
)


def _ensure_handlers() -> None:
    # Importing registers the job handlers (pipeline, deploy).
    import app.agents.boss.jobs  # noqa: F401
    import app.agents.deploy.jobs  # noqa: F401


@celery_app.task(name="aakaario.run_job")
def run_job_task(job_id: str) -> None:
    _ensure_handlers()
    from app.workers.jobs import run_job

    asyncio.run(run_job(job_id))


@celery_app.task(name="aakaario.relay_outbox", ignore_result=True)
def relay_outbox_task() -> int:
    from app.workers.outbox_relay import relay_until_drained

    # Full jitter so N beat-driven relays never stampede Orion in lock-step.
    return relay_until_drained(jitter_seconds=random.uniform(0, 1.0))


@celery_app.task(name="aakaario.prune_outbox", ignore_result=True)
def prune_outbox_task() -> int:
    from app.workers.outbox_relay import prune_sent

    return prune_sent()


@celery_app.task(name="aakaario.check_app_health", ignore_result=True)
def check_app_health_task() -> int:
    from app.agents.maintenance.monitor import check_all

    return asyncio.run(check_all())


__all__ = ["celery_app", "run_job_task"]
