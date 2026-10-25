"""`EmbeddingClient` — the pluggable interface, so a real ML model
(sentence-transformers, an OpenAI/Cohere API, ...) can swap in later with
no change to callers, same swappable-adapter shape as `Connector` and
`WarehouseAdapter`.

`HashingEmbeddingClient` is the one concrete implementation this phase
ships: a deterministic, offline, dependency-free bag-of-words hashing
vectoriser (stopword-filtered term counts, hashed into fixed buckets,
L2-normalised). It is a real, working embedding — genuinely usable for
lexical-similarity search — but it is not a semantic model: it cannot
recognise that "automobile" and "car" are related. A real ML model was
deliberately not installed here; see PHASE_SUMMARY.md's Scope decisions
for why (`sentence-transformers` pulls in a multi-gigabyte `torch`
dependency, and this environment has no GPU to make that cost worthwhile).
"""

from __future__ import annotations

import hashlib
import math
import re
from abc import ABC, abstractmethod

_TOKEN = re.compile(r"[a-z0-9]+")
_STOPWORDS = frozenset(
    "a an and are as at be by for from has have if in into is it its of on "
    "or that the their there these they this to was were will with your my "
    "near after today toward".split()
)


class EmbeddingClient(ABC):
    dimension: int

    @abstractmethod
    def embed(self, texts: list[str]) -> list[list[float]]:
        """Embed a batch of texts, one vector per text, each of length
        `self.dimension`."""


def _tokenize(text: str) -> list[str]:
    return [t for t in _TOKEN.findall(text.lower()) if t not in _STOPWORDS]


class HashingEmbeddingClient(EmbeddingClient):
    def __init__(self, *, dimension: int = 256) -> None:
        self.dimension = dimension

    def embed(self, texts: list[str]) -> list[list[float]]:
        return [self._embed_one(text) for text in texts]

    def _embed_one(self, text: str) -> list[float]:
        vector = [0.0] * self.dimension
        for token in _tokenize(text):
            bucket = int(hashlib.sha256(token.encode()).hexdigest(), 16) % self.dimension
            vector[bucket] += 1.0
        norm = math.sqrt(sum(v * v for v in vector))
        if norm > 0:
            vector = [v / norm for v in vector]
        return vector


__all__ = ["EmbeddingClient", "HashingEmbeddingClient"]
