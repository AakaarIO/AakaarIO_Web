# app/agents/boss/agent_dispatcher.py
# BA-T02 — Agent Dispatcher.
# Puts an AgentTaskMessage on the right queue and starts a timeout watchdog.
#
# Celery is used when a broker is reachable; otherwise the dispatcher runs the
# agent in-process. That keeps the whole pipeline testable without Redis.

import asyncio
import logging
from typing import Awaitable, Callable, Optional

from app.models.pipeline import AgentId, TaskStatus
from app.services.audit_service import Event, audit
from .schemas import AgentTaskMessage
from .state_machine import StateMachine, TaskTransitionError, state_machine

log = logging.getLogger("aakaario.boss.dispatcher")

QUEUE_FOR_AGENT: dict[int, str] = {
    AgentId.BLUEPRINT.value: "blueprint_tasks",
    AgentId.BACKEND.value: "backend_tasks",
    AgentId.FRONTEND.value: "frontend_tasks",
    AgentId.DEPLOY.value: "deploy_tasks",
}

TASK_TIMEOUT_SECONDS = 180
HARD_EXPIRY_SECONDS = 200


class DispatchError(RuntimeError):
    pass


# Agent runners registered at startup: agent_id -> async fn(message) -> artifact_key
AgentRunner = Callable[[AgentTaskMessage], Awaitable[Optional[str]]]
_runners: dict[int, AgentRunner] = {}


def register_runner(agent_id: int, runner: AgentRunner) -> None:
    _runners[agent_id] = runner
    log.info("registered runner for agent %s", agent_id)


class AgentDispatcher:
    def __init__(self, sm: StateMachine | None = None, use_celery: bool | None = None):
        self._sm = sm or state_machine
        self._use_celery = self._celery_available() if use_celery is None else use_celery

    @staticmethod
    def _celery_available() -> bool:
        try:
            import redis
            client = redis.Redis(host="localhost", port=6379, socket_connect_timeout=0.25)
            client.ping()
            return True
        except Exception:
            log.info("no broker reachable — dispatcher will run agents in-process")
            return False

    def queue_for(self, agent_id: int) -> str:
        try:
            return QUEUE_FOR_AGENT[agent_id]
        except KeyError:
            raise DispatchError(f"no queue registered for agent_id={agent_id}")

    async def dispatch(self, message: AgentTaskMessage) -> str:
        """
        Enqueue (or run) one task. Flips the row to PROCESSING and audits the
        dispatch before any work begins.

        Returns the celery task id, or the local task id when running in-process.
        """
        if not message.verify():
            raise DispatchError(f"payload_hash mismatch on task {message.task_id}")

        queue = self.queue_for(message.agent_id)

        try:
            self._sm.mark_processing(message.task_id, queue=queue)
        except TaskTransitionError as e:
            raise DispatchError(f"cannot dispatch task {message.task_id}: {e}") from e

        audit.log(
            Event.TASK_DISPATCHED,
            task_id=message.task_id,
            project_id=message.project_id,
            payload={
                "agent_id": message.agent_id,
                "task_type": message.task_type,
                "queue": queue,
                "retry_count": message.retry_count,
            },
        )

        if self._use_celery:
            return self._dispatch_celery(message, queue)
        return await self._dispatch_inprocess(message)

    def _dispatch_celery(self, message: AgentTaskMessage, queue: str) -> str:
        from app.workers.celery_app import run_agent_task  # local import; optional dep
        result = run_agent_task.apply_async(
            args=[message.model_dump_json()],
            queue=queue,
            task_id=message.task_id,
            expires=HARD_EXPIRY_SECONDS,
        )
        log.info("dispatched task %s to %s (celery)", message.task_id, queue)
        return str(result.id)

    async def _dispatch_inprocess(self, message: AgentTaskMessage) -> str:
        runner = _runners.get(message.agent_id)
        if runner is None:
            raise DispatchError(f"no runner registered for agent {message.agent_id}")

        audit.log(Event.TASK_STARTED, task_id=message.task_id,
                  project_id=message.project_id, payload={"mode": "in-process"})

        try:
            artifact_key = await asyncio.wait_for(
                runner(message), timeout=TASK_TIMEOUT_SECONDS,
            )
        except asyncio.TimeoutError:
            audit.log(Event.TIMEOUT, task_id=message.task_id,
                      project_id=message.project_id,
                      payload={"timeout_seconds": TASK_TIMEOUT_SECONDS})
            self._sm.mark_failed(
                message.task_id, TaskStatus.PROCESSING,
                reason=f"timeout after {TASK_TIMEOUT_SECONDS}s",
            )
            raise DispatchError(f"task {message.task_id} timed out") from None
        except Exception as e:
            self._sm.mark_failed(
                message.task_id, TaskStatus.PROCESSING, reason=f"{type(e).__name__}: {e}",
            )
            raise

        self._sm.mark_submitted(message.task_id, artifact_key)
        audit.log(Event.OUTPUT_SUBMITTED, task_id=message.task_id,
                  project_id=message.project_id, payload={"artifact_key": artifact_key})
        return message.task_id

    async def dispatch_parallel(self, messages: list[AgentTaskMessage]) -> list:
        """
        BA-T02 — enqueue Backend and Frontend together once Blueprint is approved.
        Returns results positionally; a failure surfaces as the exception object
        rather than cancelling its sibling.
        """
        if not messages:
            return []
        log.info("parallel dispatch of %d tasks", len(messages))
        return await asyncio.gather(
            *(self.dispatch(m) for m in messages), return_exceptions=True,
        )


dispatcher = AgentDispatcher()
