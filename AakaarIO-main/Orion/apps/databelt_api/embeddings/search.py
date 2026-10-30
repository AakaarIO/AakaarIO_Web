"""Pure cosine-similarity nearest-neighbor search over in-memory vectors.

Mirrors the ranking pgvector's own `<=>` cosine-distance operator would
produce (`ORDER BY embedding <=> query_vector`) — this module exists so
that ranking behaviour is provable directly, offline, with no Postgres or
pgvector extension involved; `apps.databelt_api.embeddings.store` wires the
identical concept to a real `document_chunks` table for production use.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Generic, TypeVar

IdT = TypeVar("IdT")


class SearchError(Exception):
    """A malformed vector (wrong dimension, all-zero) was supplied."""


@dataclass(frozen=True, slots=True)
class NeighborResult(Generic[IdT]):
    id: IdT
    similarity: float


def cosine_similarity(a: list[float], b: list[float]) -> float:
    if len(a) != len(b):
        raise SearchError(f"dimension mismatch: {len(a)} vs {len(b)}")
    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(x * x for x in b))
    if norm_a == 0 or norm_b == 0:
        return 0.0
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    return dot / (norm_a * norm_b)


def nearest_neighbors(
    query_vector: list[float], candidates: list[tuple[IdT, list[float]]], *, k: int = 5
) -> list[NeighborResult[IdT]]:
    """Highest cosine similarity first; ties broken by candidate order
    (stable sort), so results are deterministic for identical input."""
    scored = [
        NeighborResult(id=candidate_id, similarity=cosine_similarity(query_vector, vector))
        for candidate_id, vector in candidates
    ]
    scored.sort(key=lambda r: r.similarity, reverse=True)
    return scored[:k]


__all__ = ["NeighborResult", "SearchError", "cosine_similarity", "nearest_neighbors"]
