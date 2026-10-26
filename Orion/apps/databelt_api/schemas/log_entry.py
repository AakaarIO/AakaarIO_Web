"""Response schema for the log query API."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict

from shared.db.models.log_entry import LogLevel


class LogEntryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    level: LogLevel
    message: str
    source: str
    run_id: uuid.UUID | None
    pipeline_id: uuid.UUID | None
    node_id: uuid.UUID | None
    context: dict[str, Any]
    created_at: datetime


__all__ = ["LogEntryRead"]
