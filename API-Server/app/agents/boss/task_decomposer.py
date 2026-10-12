# app/agents/boss/task_decomposer.py
# BA-T01 — Task Decomposer.
# Turns one user generation request into ordered AgentTaskMessage objects with
# the correct dependency graph, and persists a row per task.
#
# Execution order: Agent 1 -> (Agent 2 ‖ Agent 3) -> Agent 4
# The Deploy Agent (4) is DISABLED for now — see INCLUDE_DEPLOY.

import logging
from uuid import uuid4

from sqlmodel import Session

from app.agents.blueprint.schemas import PlanConstraints
from app.models import engine
from app.models.pipeline import AgentId, GenerationTask, TaskStatus, TaskType
from app.services.audit_service import Event, audit
from .schemas import AgentTaskMessage, TaskContext

log = logging.getLogger("aakaario.boss.decomposer")

# Deploy Agent is out of scope for this phase. Flip to True once Agent 4 exists.
INCLUDE_DEPLOY = False


def decompose(
    project_id: str,
    user_id: str,
    requirement: str,
    plan_config: PlanConstraints | None = None,
    *,
    db_engine=None,
    include_deploy: bool | None = None,
) -> list[AgentTaskMessage]:
    """
    Create one task per agent, all status=PENDING, retry_count=0, and return
    the sealed messages in dispatch order.

    Agent 1 has no dependencies. Agents 2 and 3 depend on Agent 1's approval.
    Agent 4 (when enabled) depends on both 2 and 3.
    """
    db_engine = db_engine or engine
    plan_config = plan_config or PlanConstraints()
    include_deploy = INCLUDE_DEPLOY if include_deploy is None else include_deploy

    blueprint_id = str(uuid4())
    backend_id = str(uuid4())
    frontend_id = str(uuid4())
    deploy_id = str(uuid4())

    specs: list[tuple[str, AgentId, TaskType, list[str]]] = [
        (blueprint_id, AgentId.BLUEPRINT, TaskType.BLUEPRINT, []),
        (backend_id, AgentId.BACKEND, TaskType.BACKEND, [blueprint_id]),
        (frontend_id, AgentId.FRONTEND, TaskType.FRONTEND, [blueprint_id]),
    ]
    if include_deploy:
        specs.append((deploy_id, AgentId.DEPLOY, TaskType.DEPLOY, [backend_id, frontend_id]))

    messages: list[AgentTaskMessage] = []
    rows: list[GenerationTask] = []

    for task_id, agent, task_type, depends_on in specs:
        message = AgentTaskMessage(
            task_id=task_id,
            agent_id=agent.value,  # type: ignore[arg-type]
            task_type=task_type.value,  # type: ignore[arg-type]
            project_id=project_id,
            user_id=user_id,
            requirement=requirement,
            retry_count=0,
            depends_on=depends_on,
            context=TaskContext(plan_config=plan_config),
        ).seal()

        messages.append(message)
        rows.append(GenerationTask(
            task_id=_uuid(task_id),
            project_id=project_id,
            user_id=user_id,
            agent_id=agent.value,
            task_type=task_type.value,
            status=TaskStatus.PENDING.value,
            retry_count=0,
            depends_on=depends_on,
            requirement=requirement,
            payload_hash=message.payload_hash,
        ))

    with Session(db_engine) as session:
        for row in rows:
            session.add(row)
        # IP-11: first project opens/advances the Deal to "Building".
        from app.services.outbox import emit, sanitise_prompt

        emit(session, "project.generation_started", tenant_key=str(user_id),
             subject=("project", str(project_id)),
             payload={"project_id": project_id, "task_count": len(rows),
                      "deploy_included": include_deploy,
                      "requirement": sanitise_prompt(requirement or "")})
        session.commit()

    audit.log(
        Event.GENERATION_STARTED,
        project_id=project_id,
        payload={
            "user_id": user_id,
            "task_count": len(messages),
            "task_ids": [m.task_id for m in messages],
            "deploy_included": include_deploy,
            "requirement_preview": (requirement or "")[:200],
        },
    )
    log.info("decomposed project %s into %d tasks", project_id, len(messages))
    return messages


def ready_tasks(messages: list[AgentTaskMessage], approved: set[str]) -> list[AgentTaskMessage]:
    """Messages whose dependencies are all in `approved`."""
    return [m for m in messages if all(d in approved for d in m.depends_on)]


def _uuid(value):
    from uuid import UUID
    return value if isinstance(value, UUID) else UUID(str(value))
