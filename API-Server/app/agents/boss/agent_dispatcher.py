# app/agents/boss/agent_dispatcher.py
# BA-T02 — Agent Dispatcher.
# Puts an AgentTaskMessage on the right queue and starts a timeout watchdog.
#
# Agents run in-process, inside whichever process runs the pipeline. The unit
# of distribution is the whole pipeline *job* (app/workers/jobs.py), which runs
# on a Celery worker in production: one queue, horizontally scaled, and the
# web process never holds a minutes-long LLM run open.
#
# (Previously this probed a hard-coded localhost:6379 and, if anything answered
# — e.g. Orion's Redis — switched to a Celery path whose worker module did not
# exist, breaking every run. P7.)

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
    def __init__(self, sm: StateMachine | None = None):
        self._sm = sm or state_machine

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

        return await self._dispatch_inprocess(message)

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
