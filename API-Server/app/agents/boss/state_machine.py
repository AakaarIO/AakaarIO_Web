# app/agents/boss/state_machine.py
# BA-T03 — Agent Task State Machine.
# The single place every status change goes through, so no task can silently
# skip a step. Transitions are guarded, serialised, and audited.

import logging
import threading
from datetime import datetime, timezone
from typing import Any, Optional

from sqlmodel import Session, select

from app.models import engine
from app.models.pipeline import (
    MAX_RETRIES, VALID_TRANSITIONS, GenerationTask, TaskStatus,
)
from app.services.audit_service import Event, audit

log = logging.getLogger("aakaario.boss.state")


class TaskTransitionError(RuntimeError):
    """Raised on an invalid or racing status change."""


# Per-task locks. Postgres would use pg_advisory_xact_lock; this is the
# portable equivalent that also works on SQLite.
_locks: dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()


def _lock_for(task_id: str) -> threading.Lock:
    with _locks_guard:
        return _locks.setdefault(str(task_id), threading.Lock())


class StateMachine:
    def __init__(self, db_engine=None):
        self._engine = db_engine or engine

    # ── reads ──────────────────────────────────────────────────────────────
    def get(self, task_id: str) -> Optional[GenerationTask]:
        with Session(self._engine) as session:
            stmt = select(GenerationTask).where(
                GenerationTask.task_id == _as_uuid(task_id)
            )
            return session.exec(stmt).first()

    def get_task_status(self, task_id: str) -> Optional[TaskStatus]:
        task = self.get(task_id)
        return TaskStatus(task.status) if task else None

    def get_retry_count(self, task_id: str) -> int:
        task = self.get(task_id)
        return task.retry_count if task else 0

    # ── the only mutator ───────────────────────────────────────────────────
    def transition(
        self,
        task_id: str,
        from_status: TaskStatus,
        to_status: TaskStatus,
        metadata: Optional[dict[str, Any]] = None,
    ) -> bool:
        """
        Move a task from one status to another.

        Returns True on success. Raises TaskTransitionError if the move is not
        in VALID_TRANSITIONS or the task is not currently in `from_status`
        (which is how a lost race is reported).
        """
        metadata = metadata or {}

        if to_status not in VALID_TRANSITIONS.get(from_status, set()):
            raise TaskTransitionError(
                f"invalid transition {from_status.value} -> {to_status.value}"
            )

        with _lock_for(task_id):
            with Session(self._engine) as session:
                stmt = select(GenerationTask).where(
                    GenerationTask.task_id == _as_uuid(task_id)
                )
                task = session.exec(stmt).first()
                if task is None:
                    raise TaskTransitionError(f"no such task {task_id}")

                if task.status != from_status.value:
                    raise TaskTransitionError(
                        f"task {task_id} is {task.status}, expected {from_status.value} "
                        f"(lost race to another worker)"
                    )

                task.status = to_status.value

                # retry_count increments on the FAILED -> PENDING re-dispatch.
                if from_status == TaskStatus.FAILED and to_status == TaskStatus.PENDING:
                    task.retry_count += 1

                if to_status == TaskStatus.PROCESSING:
                    task.dispatched_at = datetime.now(timezone.utc)
                if to_status in (TaskStatus.APPROVED, TaskStatus.ESCALATED):
                    task.completed_at = datetime.now(timezone.utc)
                if "artifact_key" in metadata:
                    task.artifact_key = metadata["artifact_key"]
                if "feedback" in metadata:
                    task.last_feedback = metadata["feedback"]

                session.add(task)
                # IP-12: per-agent latency/retry/failure analytics in Orion,
                # committed atomically with the status change.
                from app.services.outbox import emit

                emit(session, "task.state_changed", tenant_key=str(task.user_id),
                     subject=("task", str(task_id)), agent=task.agent_id,
                     payload={"project_id": task.project_id, "from": from_status.value,
                              "to": to_status.value, "retry_count": task.retry_count,
                              "agent_id": task.agent_id, "task_type": task.task_type})
                session.commit()
                session.refresh(task)
                retry_count = task.retry_count
                project_id = task.project_id

        audit.log(
            Event.STATE_TRANSITION,
            task_id=str(task_id),
            project_id=project_id,
            payload={
                "old_status": from_status.value,
                "new_status": to_status.value,
                "retry_count": retry_count,
                **{k: v for k, v in metadata.items() if k != "feedback"},
            },
        )
        log.info("task %s: %s -> %s", task_id, from_status.value, to_status.value)
        return True

    # ── convenience wrappers used by the dispatcher/reviewer ───────────────
    def mark_processing(self, task_id: str, **meta) -> bool:
        return self.transition(task_id, TaskStatus.PENDING, TaskStatus.PROCESSING, meta)

    def mark_submitted(self, task_id: str, artifact_key: str | None = None) -> bool:
        return self.transition(
            task_id, TaskStatus.PROCESSING, TaskStatus.SUBMITTED,
            {"artifact_key": artifact_key} if artifact_key else {},
        )

    def mark_reviewing(self, task_id: str) -> bool:
        return self.transition(task_id, TaskStatus.SUBMITTED, TaskStatus.REVIEWING)

    def mark_approved(self, task_id: str, **meta) -> bool:
        return self.transition(task_id, TaskStatus.REVIEWING, TaskStatus.APPROVED, meta)

    def mark_failed(self, task_id: str, from_status: TaskStatus, **meta) -> bool:
        return self.transition(task_id, from_status, TaskStatus.FAILED, meta)

    def requeue(self, task_id: str, **meta) -> bool:
        """FAILED -> PENDING. Increments retry_count."""
        return self.transition(task_id, TaskStatus.FAILED, TaskStatus.PENDING, meta)

    def escalate(self, task_id: str, from_status: TaskStatus, **meta) -> bool:
        return self.transition(task_id, from_status, TaskStatus.ESCALATED, meta)

    def can_retry(self, task_id: str) -> bool:
        return self.get_retry_count(task_id) < MAX_RETRIES - 1


def _as_uuid(value):
    from uuid import UUID
    return value if isinstance(value, UUID) else UUID(str(value))


state_machine = StateMachine()
