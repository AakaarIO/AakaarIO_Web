"""Celery tasks for async agent execution.

This module contains all Celery tasks for running AI agents in the background.
Tasks are designed to:
1. Accept Pydantic-serialized input (dict/json)
2. Run async agent code using asyncio event loop
3. Store results in Redis context store
4. Return task status for polling
"""

import asyncio
import json
import logging
from typing import Optional
from uuid import uuid4

from celery import Task
from celery.exceptions import SoftTimeLimitExceeded

from app.ai.schemas import AgentTaskMessage, AgentState, GenerationResult
from app.ai.context_store import context_store
from app.core.celery_app import celery_app
from app.agents.blueprint_agent import blueprint_agent

log = logging.getLogger(__name__)


class AsyncTask(Task):
    """Base Celery task that provides async execution support."""
    
    def run_async(self, coro):
        """Run an async coroutine in the event loop."""
        try:
            loop = asyncio.get_event_loop()
        except RuntimeError:
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
        return loop.run_until_complete(coro)


@celery_app.task(
    base=AsyncTask,
    bind=True,
    name="app.agents.celery_tasks.generate_blueprint",
    max_retries=3,
    default_retry_delay=30,  # Retry after 30 seconds
    time_limit=600,  # 10 minutes hard limit
    soft_time_limit=540,  # 9 minutes soft limit
)
def generate_blueprint(self, task_data: dict) -> dict:
    """
    Celery task to generate blueprint from user description.
    
    Args:
        task_data: Serialized AgentTaskMessage as dict
        
    Returns:
        dict containing task_id, state, and result info
        
    The frontend polls for status using the task_id.
    """
    task_id = task_data.get("task_id", str(uuid4()))
    project_id = task_data.get("project_id", str(uuid4()))
    
    log.info(f"[Celery Task] generate_blueprint started: task_id={task_id}")
    
    try:
        # Deserialize task data into Pydantic model
        task = AgentTaskMessage.model_validate(task_data)
        
        # Run the async blueprint agent
        result: GenerationResult = self.run_async(blueprint_agent.run(task))
        
        # Store final result in context store for retrieval
        result_dict = {
            "task_id": result.task_id,
            "project_id": result.project_id,
            "state": result.state.value if hasattr(result.state, 'value') else str(result.state),
            "blueprint": result.blueprint.model_dump() if result.blueprint else None,
            "error": result.error,
            "retry_count": result.retry_count,
            "usage": result.usage,
        }
        
        # Update job state in Redis for SSE polling
        asyncio.run(context_store.set_job_state(
            task_id, 
            result.state, 
            f"Blueprint generation {result.state.value if hasattr(result.state, 'value') else result.state}"
        ))
        
        log.info(f"[Celery Task] generate_blueprint completed: task_id={task_id}, state={result.state}")
        
        return {
            "task_id": task_id,
            "project_id": project_id,
            "state": result_dict["state"],
            "success": result.state == AgentState.APPROVED,
            "result": result_dict,
        }
        
    except SoftTimeLimitExceeded:
        log.error(f"[Celery Task] generate_blueprint soft time limit exceeded: task_id={task_id}")
        asyncio.run(context_store.set_job_state(task_id, AgentState.FAILED, "Task timed out (9 minutes)"))
        raise self.retry(exc=Exception("Soft time limit exceeded"), countdown=60)
        
    except Exception as exc:
        log.error(f"[Celery Task] generate_blueprint failed: task_id={task_id}, error={exc}")
        
        # Update job state to FAILED
        try:
            asyncio.run(context_store.set_job_state(task_id, AgentState.FAILED, str(exc)))
        except Exception:
            pass
        
        # Retry if we haven't exceeded max retries
        if self.request.retries < self.max_retries:
            log.info(f"[Celery Task] Retrying task: task_id={task_id}, retry={self.request.retries + 1}")
            raise self.retry(exc=exc, countdown=30)
        
        # Final failure after all retries
        return {
            "task_id": task_id,
            "project_id": project_id,
            "state": "FAILED",
            "success": False,
            "error": str(exc),
            "retries_exhausted": True,
        }


@celery_app.task(name="app.agents.celery_tasks.get_task_status")
def get_task_status(task_id: str) -> dict:
    """
    Get the current status of a Celery task.
    
    Args:
        task_id: The Celery task ID
        
    Returns:
        dict with status, result, and any error info
    """
    from app.core.celery_app import get_task_info
    
    info = get_task_info(task_id)
    
    # Also check Redis context store for additional metadata
    try:
        job_state = asyncio.run(context_store.get_job_state(task_id))
    except Exception:
        job_state = None
    
    return {
        "task_id": task_id,
        "celery_status": info["status"],
        "job_state": job_state,
        "result": info["result"],
        "ready": info["status"] in ["SUCCESS", "FAILURE", "REVOKED"],
    }


# Placeholder tasks for future agents (to be implemented)

@celery_app.task(
    base=AsyncTask,
    bind=True,
    name="app.agents.celery_tasks.generate_backend",
    max_retries=3,
    time_limit=900,  # 15 minutes for backend generation
)
def generate_backend(self, task_data: dict) -> dict:
    """Placeholder for Backend Agent task."""
    return {
        "task_id": task_data.get("task_id"),
        "state": "PENDING",
        "message": "Backend Agent not yet implemented",
        "success": False,
    }


@celery_app.task(
    base=AsyncTask,
    bind=True,
    name="app.agents.celery_tasks.generate_frontend",
    max_retries=3,
    time_limit=900,
)
def generate_frontend(self, task_data: dict) -> dict:
    """Placeholder for Frontend Agent task."""
    return {
        "task_id": task_data.get("task_id"),
        "state": "PENDING",
        "message": "Frontend Agent not yet implemented",
        "success": False,
    }


@celery_app.task(
    base=AsyncTask,
    bind=True,
    name="app.agents.celery_tasks.deploy_application",
    max_retries=2,
    time_limit=600,
)
def deploy_application(self, task_data: dict) -> dict:
    """Placeholder for Deploy Agent task."""
    return {
        "task_id": task_data.get("task_id"),
        "state": "PENDING",
        "message": "Deploy Agent not yet implemented",
        "success": False,
    }
