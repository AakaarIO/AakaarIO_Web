"""Pydantic v2 schemas for Runs."""

from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from shared.runs.state_machine import RunState


class RunCreate(BaseModel):
    run_type: str = Field(min_length=1, max_length=100)
    target_type: str | None = Field(default=None, max_length=100)
    target_id: str | None = Field(default=None, max_length=100)


class RunRead(BaseModel):
    """Read model. Note there is no `workspace_id` field — tenancy is implied
    by the caller's token and is not something the API echoes back.
    """

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    run_type: str
    target_type: str | None
    target_id: str | None
    state: RunState
    attempt: int
    progress: Decimal
    records_processed: int
    started_at: datetime | None
    finished_at: datetime | None
    error: str | None
    output: dict[str, Any] | None
    created_at: datetime
    updated_at: datetime


class RunListResponse(BaseModel):
    items: list[RunRead]
    total: int


__all__ = ["RunCreate", "RunListResponse", "RunRead"]
