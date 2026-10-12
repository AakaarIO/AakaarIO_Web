# app/agents/boss/escalation_handler.py
# BA-T06 — Escalation Handler.
# What happens when an agent fails its 3rd retry. No auto-generation may fail
# silently or loop forever.

import logging
from typing import Any, Optional

from sqlmodel import Session

from app.models import engine
from app.models.pipeline import MAX_RETRIES, EscalationTicket, TaskStatus
from app.services.audit_service import Event, audit
from .state_machine import StateMachine, state_machine

log = logging.getLogger("aakaario.boss.escalation")


class EscalationHandler:
    def __init__(self, sm: StateMachine | None = None, db_engine=None):
        self._sm = sm or state_machine
        self._engine = db_engine or engine

    def should_escalate(self, task_id: str) -> bool:
        """True once the task has burned all MAX_RETRIES attempts."""
        return self._sm.get_retry_count(task_id) >= MAX_RETRIES - 1

    def escalate(
        self,
        task_id: str,
        *,
        from_status: TaskStatus = TaskStatus.REVIEWING,
        reason: str = "",
        attempt_history: Optional[list[dict[str, Any]]] = None,
    ) -> EscalationTicket:
        """
        Transition to ESCALATED and write a support ticket carrying EVERY
        attempt's output and feedback — not just the last one.
        """
        task = self._sm.get(task_id)
        if task is None:
            raise ValueError(f"no such task {task_id}")

        self._sm.escalate(task_id, from_status, reason=reason)

        ticket = EscalationTicket(
            task_id=str(task_id),
            project_id=task.project_id,
            agent_id=task.agent_id,
            reason=reason or f"failed {MAX_RETRIES} consecutive attempts",
            attempt_history=attempt_history or [],
        )
        with Session(self._engine) as session:
            session.add(ticket)
            session.flush()
            # IP-13: a CRM Task "Generation escalated" in Orion.
            from app.services.outbox import emit

            emit(session, "task.escalated", tenant_key=str(task.user_id),
                 subject=("ticket", str(ticket.id)), agent=task.agent_id,
                 payload={"project_id": task.project_id, "task_id": str(task_id),
                          "agent_id": task.agent_id, "reason": ticket.reason[:300],
                          "attempts": len(ticket.attempt_history)})
            session.commit()
            session.refresh(ticket)

        audit.log(
            Event.TASK_ESCALATED,
            task_id=str(task_id),
            project_id=task.project_id,
            payload={
                "agent_id": task.agent_id,
                "reason": ticket.reason,
                "retry_count": task.retry_count,
                "attempts_recorded": len(ticket.attempt_history),
                "ticket_id": ticket.id,
            },
        )
        self._alert(ticket)
        log.error("task %s ESCALATED after %d retries: %s",
                  task_id, task.retry_count, ticket.reason)
        return ticket

    def _alert(self, ticket: EscalationTicket) -> None:
        """
        Alert hook. The state transition and the ticket record are what matter
        this phase; wire Slack/PagerDuty here when the webhook exists.
        """
        log.critical(
            "ESCALATION ticket=%s project=%s agent=%s — human review required",
            ticket.id, ticket.project_id, ticket.agent_id,
        )


escalation_handler = EscalationHandler()
