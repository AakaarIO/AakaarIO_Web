"""Request/response schemas for the embeddings API."""

from __future__ import annotations

import uuid
from typing import Any

from pydantic import BaseModel, ConfigDict


class EmbedDocumentRequest(BaseModel):
    source_type: str
    source_id: str
    text: str
    metadata: dict[str, Any] = {}


class ChunkRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    source_type: str
    source_id: str
    chunk_index: int
    chunk_text: str


class SearchRequest(BaseModel):
    query: str
    k: int = 5


__all__ = ["ChunkRead", "EmbedDocumentRequest", "SearchRequest"]
