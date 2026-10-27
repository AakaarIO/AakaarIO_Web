"""`DocumentChunk` — one embedded chunk of a source document, stored with
its vector via pgvector.

`EMBEDDING_DIMENSION` must match the dimension every registered
`EmbeddingClient` implementation actually produces (see
`apps.databelt_api.embeddings.client`); `pgvector.sqlalchemy.Vector` is a
fixed-width column type, so a client that produced a different dimension
would fail at insert time — a real, useful bug, not one to work around.
"""

from __future__ import annotations

from typing import Any

from pgvector.sqlalchemy import Vector
from sqlalchemy import Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity

EMBEDDING_DIMENSION = 256


class DocumentChunk(WorkspaceEntity):
    __tablename__ = "document_chunks"

    # What this chunk came from — a source-agnostic (type, id) pair rather
    # than a foreign key to one specific table, since embeddings will need
    # to cover deals, notes, tickets, documents, etc. across the platform.
    source_type: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    source_id: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    chunk_index: Mapped[int] = mapped_column(Integer, nullable=False)
    chunk_text: Mapped[str] = mapped_column(Text, nullable=False)
    embedding: Mapped[list[float]] = mapped_column(Vector(EMBEDDING_DIMENSION), nullable=False)
    metadata_: Mapped[dict[str, Any]] = mapped_column(
        "metadata", JSONB, nullable=False, server_default="{}"
    )

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<DocumentChunk {self.source_type}:{self.source_id}#{self.chunk_index}>"


__all__ = ["EMBEDDING_DIMENSION", "DocumentChunk"]
