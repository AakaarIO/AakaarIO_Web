"""Pydantic v2 schemas for Task."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from apps.crm_api.models.task import TaskStatus

Stage = Literal["todo", "in_progress", "review", "done"]
# urgent, high, medium, low: shown as P0 to P3
Priority = Literal["urgent", "high", "medium", "low"]
Kind = Literal["task", "bug"]
Size = Literal["S", "M", "L"]


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    due_date: date | None = None
    assigned_to: uuid.UUID | None = None
    lead_id: uuid.UUID | None = None
    deal_id: uuid.UUID | None = None
    session_id: uuid.UUID | None = None
    #: Left out: the session's team, else the assignee's team if they're in only one.
    team_id: uuid.UUID | None = None
    priority: Priority = "medium"
    kind: Kind = "task"
    size: Size = "M"
    # Also make a GitHub issue in this repository (GET /api/v1/github/targets).
    github_repo_id: int | None = None


class TaskUpdate(BaseModel):
    """Only the fields sent are changed. Sending null clears a due date,
    assignee, session or description."""

    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    due_date: date | None = None
    assigned_to: uuid.UUID | None = None
    session_id: uuid.UUID | None = None
    team_id: uuid.UUID | None = None
    priority: Priority | None = None
    kind: Kind | None = None
    size: Size | None = None
    stage: Stage | None = None

    @model_validator(mode="after")
    def _required_stay_set(self) -> TaskUpdate:
        for name in ("title", "priority", "kind", "size", "stage"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{name} can't be empty")
        return self


class GithubIssue(BaseModel):
    repo: str
    number: int | None
    url: str | None
    state: Literal["open", "closed"] | None
    status: Literal["pending", "synced", "failed"]
    board: Literal["none", "wanted", "added", "refused"]
    error: str | None


class GithubActivity(BaseModel):
    """A commit or pull request that names this task."""

    kind: Literal["commit", "pull"]
    repo: str
    ref: str  # short sha, or "#12"
    title: str
    url: str
    state: str | None
    at: datetime | None


class TaskRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    description: str | None
    due_date: date | None
    original_due_date: date | None
    status: TaskStatus
    stage: Stage
    priority: Priority
    kind: Kind
    size: Size
    completed_at: datetime | None
    submitted_at: datetime | None
    sent_back: int
    assigned_to: uuid.UUID | None
    created_by: uuid.UUID | None
    lead_id: uuid.UUID | None
    deal_id: uuid.UUID | None
    session_id: uuid.UUID | None
    team_id: uuid.UUID | None = None
    created_at: datetime
    updated_at: datetime
    # Filled in by the router for this caller.
    assignee_name: str | None = None
    team_name: str | None = None
    timeliness: Literal["early", "on_time", "late"] | None = None
    can_edit: bool = False
    can_move: bool = False
    can_approve: bool = False
    github: GithubIssue | None = None
    github_activity: list[GithubActivity] = []


class TaskEventRead(BaseModel):
    id: uuid.UUID
    kind: str
    before: str | None
    after: str | None
    by: str
    at: datetime


class PersonRef(BaseModel):
    id: uuid.UUID
    name: str


__all__ = [
    "GithubActivity",
    "GithubIssue",
    "PersonRef",
    "TaskCreate",
    "TaskEventRead",
    "TaskRead",
    "TaskUpdate",
]
