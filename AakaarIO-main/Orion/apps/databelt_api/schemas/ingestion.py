"""Pydantic v2 schemas for triggering an ingestion."""

from __future__ import annotations

import uuid

from pydantic import BaseModel, Field

from shared.runs.schemas import RunRead


class IngestionTriggerRequest(BaseModel):
    source_id: uuid.UUID
    chunk_size: int = Field(default=1_000, ge=1, le=100_000)


class IngestionTriggerResponse(BaseModel):
    run: RunRead


__all__ = ["IngestionTriggerRequest", "IngestionTriggerResponse"]
