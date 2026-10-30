"""Request/response schemas for the CDC/streaming API."""

from __future__ import annotations

from pydantic import BaseModel


class CdcPollRequest(BaseModel):
    table_name: str
    key_column: str = "id"


class CdcPollResponse(BaseModel):
    events_published: int


class ConsumeRequest(BaseModel):
    table_name: str
    max_attempts: int = 3
    batch_size: int = 100


class ConsumeResponse(BaseModel):
    processed: int
    dlq_count: int
    committed_offset: int


class ReplayRequest(BaseModel):
    dlq_topic: str
    original_topic: str


class ReplayResponse(BaseModel):
    replayed: int
    committed_offset: int


__all__ = [
    "CdcPollRequest",
    "CdcPollResponse",
    "ConsumeRequest",
    "ConsumeResponse",
    "ReplayRequest",
    "ReplayResponse",
]
