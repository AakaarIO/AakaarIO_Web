# app/models/pipeline.py
# Persistence for the Boss Agent orchestration layer.
# Uses SQLModel so these tables are created by the same
# SQLModel.metadata.create_all(engine) call in app/cai.py as the rest of the app.

from datetime import datetime, timezone
from enum import Enum
from typing import Optional
from uuid import UUID, uuid4

from sqlmodel import Field, SQLModel, Column, JSON


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class TaskStatus(str, Enum):
    """BA-T03 — the only statuses a task may hold."""
    PENDING = "PENDING"
    PROCESSING = "PROCESSING"
    SUBMITTED = "SUBMITTED"
    REVIEWING = "REVIEWING"
    FAILED = "FAILED"
    APPROVED = "APPROVED"
    ESCALATED = "ESCALATED"


# The explicit transition map. Anything not listed here is rejected.
VALID_TRANSITIONS: dict[TaskStatus, set[TaskStatus]] = {
    TaskStatus.PENDING:    {TaskStatus.PROCESSING},
    TaskStatus.PROCESSING: {TaskStatus.SUBMITTED, TaskStatus.FAILED},
    TaskStatus.SUBMITTED:  {TaskStatus.REVIEWING},
    TaskStatus.REVIEWING:  {TaskStatus.APPROVED, TaskStatus.FAILED, TaskStatus.ESCALATED},
    TaskStatus.FAILED:     {TaskStatus.PENDING, TaskStatus.ESCALATED},
    TaskStatus.APPROVED:   set(),      # terminal
    TaskStatus.ESCALATED:  set(),      # terminal
}

MAX_RETRIES = 3


class AgentId(int, Enum):
    BLUEPRINT = 1
    BACKEND = 2
    FRONTEND = 3
    DEPLOY = 4


class TaskType(str, Enum):
    BLUEPRINT = "BLUEPRINT"
    BACKEND = "BACKEND"
    FRONTEND = "FRONTEND"
    DEPLOY = "DEPLOY"


class GenerationTask(SQLModel, table=True):
    """One row per agent task in a generation run."""
    __tablename__ = "generation_tasks"

    task_id: UUID = Field(default_factory=uuid4, primary_key=True)
    project_id: str = Field(index=True)
    user_id: str = Field(index=True)

    agent_id: int
    task_type: str
    status: str = Field(default=TaskStatus.PENDING.value, index=True)
    retry_count: int = Field(default=0)

    # 'task_id' strings this task waits on before it may be dispatched.
    depends_on: list = Field(default_factory=list, sa_column=Column(JSON))

    requirement: str = Field(default="")
    payload_hash: str = Field(default="")
    artifact_key: Optional[str] = Field(default=None)
    last_feedback: Optional[dict] = Field(default=None, sa_column=Column(JSON))

    celery_task_id: Optional[str] = Field(default=None)
    created_at: datetime = Field(default_factory=utcnow)
    dispatched_at: Optional[datetime] = Field(default=None)
    completed_at: Optional[datetime] = Field(default=None)


class AuditEvent(SQLModel, table=True):
    """
    BA-T04 — append-only audit trail.
    Immutability is enforced by a DB trigger (see services/audit_service.py),
    not by application code.
    """
    __tablename__ = "audit_events"

    id: Optional[int] = Field(default=None, primary_key=True)
    event_type: str = Field(index=True)
    task_id: Optional[str] = Field(default=None, index=True)
    project_id: Optional[str] = Field(default=None, index=True)
    actor_type: str = Field(default="SYSTEM")
    payload: dict = Field(default_factory=dict, sa_column=Column(JSON))
    # ISO-8601 with microseconds; sequence disambiguates same-microsecond writes.
    created_at: datetime = Field(default_factory=utcnow, index=True)
    sequence: int = Field(default=0, index=True)


class EscalationTicket(SQLModel, table=True):
    """BA-T06 — raised when an agent exhausts its retries."""
    __tablename__ = "escalation_tickets"

    id: Optional[int] = Field(default=None, primary_key=True)
    task_id: str = Field(index=True)
    project_id: str = Field(index=True)
    agent_id: int
    reason: str = Field(default="")
    # Every attempt's output + feedback, not just the last one.
    attempt_history: list = Field(default_factory=list, sa_column=Column(JSON))
    created_at: datetime = Field(default_factory=utcnow)
    resolved: bool = Field(default=False)


# ── Boss workflow (app/agents/boss/workflow.py) ─────────────────────────────
class BossRun(SQLModel, table=True):
    """One user request taken end-to-end by the Boss: plan → agents → gate → release → monitor.

    Survives restarts: status, plan, every agent task with its attempts and
    structured results, the quality gate, the release (candidate, production,
    rollback), approvals and an audited transition log.
    """
    __tablename__ = "boss_runs"

    id: str = Field(default_factory=lambda: uuid4().hex, primary_key=True)
    user_id: str = Field(index=True)
    user_email: str = ""
    project_id: str = Field(index=True)         # also the Deployer project id
    project_name: str = ""
    requirement: str = ""
    request_type: str = "new_app"
    status: str = Field(default="RECEIVED", index=True)
    plan: dict = Field(default_factory=dict, sa_column=Column(JSON))       # task graph + acceptance criteria
    tasks: dict = Field(default_factory=dict, sa_column=Column(JSON))      # agent -> {status, attempts, result, feedback}
    gate: dict = Field(default_factory=dict, sa_column=Column(JSON))       # latest Boss quality gate
    release: dict = Field(default_factory=dict, sa_column=Column(JSON))    # candidate / production / rollback / health
    monitoring: dict = Field(default_factory=dict, sa_column=Column(JSON))
    approvals: list = Field(default_factory=list, sa_column=Column(JSON))
    transitions: list = Field(default_factory=list, sa_column=Column(JSON))
    retry_limit: int = Field(default=MAX_RETRIES)
    report: dict = Field(default_factory=dict, sa_column=Column(JSON))
    error: str = ""
    lease_until: Optional[datetime] = Field(default=None)
    lease_owner: Optional[str] = Field(default=None, max_length=96)  # the process driving the run (app/agents/boss/workflow.py)
    created_at: datetime = Field(default_factory=utcnow, index=True)
    updated_at: datetime = Field(default_factory=utcnow)


class BossArtifact(SQLModel, table=True):
    """What one agent produced on one attempt (files + its structured result)."""
    __tablename__ = "boss_artifacts"

    id: Optional[int] = Field(default=None, primary_key=True)
    run_id: str = Field(index=True)
    agent: str
    attempt: int
    files: dict = Field(default_factory=dict, sa_column=Column(JSON))      # path -> text
    result: dict = Field(default_factory=dict, sa_column=Column(JSON))     # AgentResult
    created_at: datetime = Field(default_factory=utcnow)


class BossMessage(SQLModel, table=True):
    """Progress the Boss (and specialists, summarised) report to the user — once each."""
    __tablename__ = "boss_messages"

    id: Optional[int] = Field(default=None, primary_key=True)
    run_id: str = Field(index=True)
    agent: str = "bolt"  # Bolt is the Boss
    phase: str = ""
    text: str
    dedupe_key: str = Field(index=True)
    at: datetime = Field(default_factory=utcnow, index=True)


# ── Stage gates (app/agents/boss/stages.py) ─────────────────────────────────
class BossStageGate(SQLModel, table=True):
    """The persistent gate of one lifecycle stage of one run (blueprint, backend, …, delivery)."""
    __tablename__ = "boss_stage_gates"

    id: Optional[int] = Field(default=None, primary_key=True)
    run_id: str = Field(index=True)
    stage: str = Field(index=True)
    status: str = Field(default="PENDING", index=True)
    owner: str = ""                      # who does the work (agent / service)
    attempts: int = Field(default=0)     # review rounds
    detail: str = ""                     # why it's in this state (waiting for …, blocked because …)
    last_decision: dict = Field(default_factory=dict, sa_column=Column(JSON))
    history: list = Field(default_factory=list, sa_column=Column(JSON))   # {from, to, by, at, why}
    updated_at: datetime = Field(default_factory=utcnow)


class BossReview(SQLModel, table=True):
    """Append-only: one submission to Bolt and Bolt's structured decision on it."""
    __tablename__ = "boss_reviews"

    id: Optional[int] = Field(default=None, primary_key=True)
    run_id: str = Field(index=True)
    stage: str = Field(index=True)
    submitted_by: str
    reviewer: str = "bolt"
    submission: dict = Field(default_factory=dict, sa_column=Column(JSON))
    decision: str                        # APPROVED | CHANGES_REQUESTED | BLOCKED | FAILED
    passed_criteria: list = Field(default_factory=list, sa_column=Column(JSON))
    failed_criteria: list = Field(default_factory=list, sa_column=Column(JSON))
    evidence: list = Field(default_factory=list, sa_column=Column(JSON))
    required_fixes: list = Field(default_factory=list, sa_column=Column(JSON))
    next_owner: str = ""
    retry_count: int = 0
    next_action: str = ""
    at: datetime = Field(default_factory=utcnow, index=True)
