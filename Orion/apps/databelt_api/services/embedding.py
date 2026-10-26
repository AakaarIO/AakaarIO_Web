"""`EmbeddingService` — chunk, embed, store; and search.

The embedding client is injectable (defaults to `HashingEmbeddingClient`)
so a future real ML client swaps in with no caller change — the point of
`EmbeddingClient` being an interface at all.
"""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.embeddings.chunking import chunk_text
from apps.databelt_api.embeddings.client import EmbeddingClient, HashingEmbeddingClient
from apps.databelt_api.models.embedding import DocumentChunk
from apps.databelt_api.repositories.embedding import DocumentChunkRepository
from shared.audit.service import AuditService


class EmbeddingService:
    def __init__(
        self,
        session: AsyncSession,
        workspace_id: uuid.UUID,
        *,
        client: EmbeddingClient | None = None,
    ) -> None:
        self._session = session
        self._workspace_id = workspace_id
        self._repo = DocumentChunkRepository(session, workspace_id)
        self._audit = AuditService(session, workspace_id)
        self._client = client or HashingEmbeddingClient()

    async def embed_document(
        self,
        *,
        source_type: str,
        source_id: str,
        text: str,
        metadata: dict[str, Any] | None = None,
        actor_id: uuid.UUID | None,
        chunk_size: int = 200,
        overlap: int = 20,
    ) -> list[DocumentChunk]:
        """Re-embedding a source replaces its previous chunks entirely —
        stale chunks from an old version of a document must not linger
        alongside the new ones in search results."""
        await self._repo.delete_for_source(source_type, source_id)

        chunks = chunk_text(text, chunk_size=chunk_size, overlap=overlap)
        if not chunks:
            return []

        vectors = self._client.embed(chunks)
        rows = []
        for index, (chunk, vector) in enumerate(zip(chunks, vectors, strict=True)):
            row = await self._repo.create(
                source_type=source_type,
                source_id=source_id,
                chunk_index=index,
                chunk_text=chunk,
                embedding=vector,
                metadata_=metadata or {},
                created_by=actor_id,
            )
            rows.append(row)

        await self._audit.record(
            action="embedding.document_embedded",
            entity_type="document_chunk",
            entity_id=rows[0].id,
            actor_id=actor_id,
            after={"source_type": source_type, "source_id": source_id, "chunk_count": len(rows)},
        )
        return rows

    async def search(self, query_text: str, *, k: int = 5) -> list[DocumentChunk]:
        vector = self._client.embed([query_text])[0]
        return await self._repo.search(vector, k=k)


__all__ = ["EmbeddingService"]
