"""Pydantic v2 schemas for PipelineStage."""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class PipelineStageCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    order: int = Field(ge=0)
    is_won: bool = False
    is_lost: bool = False


class PipelineStageUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    order: int | None = Field(default=None, ge=0)
    is_won: bool | None = None
    is_lost: bool | None = None


class PipelineStageRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    order: int
    is_won: bool
    is_lost: bool
    created_at: datetime
    updated_at: datetime


__all__ = ["PipelineStageCreate", "PipelineStageRead", "PipelineStageUpdate"]
