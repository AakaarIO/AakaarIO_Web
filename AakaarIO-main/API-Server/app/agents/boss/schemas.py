# app/agents/boss/schemas.py
# The typed contracts that make the pipeline reliable.
# Every task dispatched from the Boss Agent conforms to AgentTaskMessage;
# every rejection conforms to FeedbackPayload.

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field

from app.agents.blueprint.schemas import PlanConstraints


Severity = Literal["BLOCKING", "ADVISORY"]
CheckStatus = Literal["PASS", "FAIL"]


class TaskContext(BaseModel):
    blueprint: Optional[dict] = None        # BlueprintJSON dump (None for Agent 1)
    api_map: Optional[dict] = None          # for the Frontend Agent
    feedback: Optional["FeedbackPayload"] = None   # None on the first attempt
    plan_config: PlanConstraints = Field(default_factory=PlanConstraints)
    prev_outputs: list[str] = Field(default_factory=list)   # artifact keys


class AgentTaskMessage(BaseModel):
    task_id: str
    agent_id: Literal[1, 2, 3, 4]
    task_type: Literal["BLUEPRINT", "BACKEND", "FRONTEND", "DEPLOY"]
    project_id: str
    user_id: str
    requirement: str = ""
    retry_count: int = 0
    depends_on: list[str] = Field(default_factory=list)
    context: TaskContext = Field(default_factory=TaskContext)
    payload_hash: str = ""
    dispatched_at: Optional[str] = None

    def compute_hash(self) -> str:
        """SHA-256 over the context, for integrity verification on receipt."""
        blob = json.dumps(
            self.context.model_dump(mode="json"), sort_keys=True, default=str,
        )
        return hashlib.sha256(blob.encode()).hexdigest()

    def seal(self) -> "AgentTaskMessage":
        self.payload_hash = self.compute_hash()
        self.dispatched_at = datetime.now(timezone.utc).isoformat()
        return self

    def verify(self) -> bool:
        return bool(self.payload_hash) and self.payload_hash == self.compute_hash()


class CheckFailure(BaseModel):
    check: str
    severity: Severity = "BLOCKING"
    detail: str
    affected_file: Optional[str] = None
    affected_line: Optional[int] = None
    # Never 'fix the errors' — always a specific, actionable instruction.
    fix_instruction: str


class CheckResult(BaseModel):
    check_id: str
    check_name: str
    status: CheckStatus
    severity: Severity = "BLOCKING"
    details: str = ""
    failures: list[CheckFailure] = Field(default_factory=list)

    @property
    def is_blocking_failure(self) -> bool:
        return self.status == "FAIL" and self.severity == "BLOCKING"


class FeedbackPayload(BaseModel):
    agent_id: int
    task_id: str
    retry_number: int
    review_timestamp: str = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )
    failures: list[CheckFailure] = Field(default_factory=list)
    passed_checks: list[str] = Field(default_factory=list)
    instruction: str = ""


TaskContext.model_rebuild()
