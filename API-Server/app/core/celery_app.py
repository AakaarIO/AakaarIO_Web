"""Celery application configuration for async task processing."""

from celery import Celery
from app.core.config import REDIS_URL

# Create Celery app with Redis as broker and backend
celery_app = Celery(
    "aakaario",
    broker=REDIS_URL,
    backend=REDIS_URL,
    include=["app.agents.celery_tasks"],  # Task modules
)

# Celery configuration
celery_app.conf.update(
    # Task serialization
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    
    # Task execution
    task_track_started=True,
    task_time_limit=600,  # 10 minutes hard limit
    task_soft_time_limit=540,  # 9 minutes soft limit (cleanup time)
    
    # Result backend
    result_expires=3600,  # Results expire after 1 hour
    result_backend=REDIS_URL,
    
    # Worker settings
    worker_prefetch_multiplier=1,  # One task at a time per worker
    worker_max_tasks_per_child=100,  # Restart worker after 100 tasks
    
    # Broker settings
    broker_connection_retry_on_startup=True,
    broker_heartbeat=30,
    
    # Task routing (optional - can add more queues later)
    task_routes={
        "app.agents.celery_tasks.generate_blueprint": {"queue": "blueprint"},
    },
    
    # Default queue
    task_default_queue="celery",
    task_default_exchange="celery",
    task_default_routing_key="celery",
)

# Beat schedule for periodic tasks (future use)
celery_app.conf.beat_schedule = {}


def get_task_info(task_id: str) -> dict:
    """Get task status and result from Celery backend."""
    result = celery_app.AsyncResult(task_id)
    return {
        "task_id": task_id,
        "status": result.status,
        "result": result.result if result.ready() else None,
    }
