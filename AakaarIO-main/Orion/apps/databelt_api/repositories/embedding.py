"""DocumentChunk repository — `search` is the one pgvector-specific query:
`Vector.cosine_distance` compiles to Postgres's `<=>` operator, ordering by
ascending distance (== descending cosine similarity), the same ranking
`apps.databelt_api.embeddings.search.nearest_neighbors` proves offline.
"""

from __future__ import annotations

from typing import Any, cast

from sqlalchemy import delete
from sqlalchemy.engine import CursorResult

from apps.databelt_api.models.embedding import DocumentChunk
from shared.db.repository import WorkspaceScopedRepository


class DocumentChunkRepository(WorkspaceScopedRepository[DocumentChunk]):
    model = DocumentChunk

    async def search(self, query_vector: list[float], *, k: int = 5) -> list[DocumentChunk]:
        result = await self._session.execute(
            self.scoped_select()
            .order_by(DocumentChunk.embedding.cosine_distance(query_vector))
            .limit(k)
        )
        return list(result.scalars().all())

    async def delete_for_source(self, source_type: str, source_id: str) -> int:
        result = cast(
            "CursorResult[Any]",
            await self._session.execute(
                delete(DocumentChunk).where(
                    DocumentChunk.workspace_id == self.workspace_id,
                    DocumentChunk.source_type == source_type,
                    DocumentChunk.source_id == source_id,
                )
            ),
        )
        return int(result.rowcount or 0)


__all__ = ["DocumentChunkRepository"]
