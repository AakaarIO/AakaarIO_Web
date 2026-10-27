"""Phase 7's third acceptance criterion: embedding a small fixture dataset
and querying "items similar to X" returns the expected nearest neighbors
in the expected order — proven end to end with the real
`HashingEmbeddingClient` and the real pure `nearest_neighbors` ranking
(the same ranking pgvector's `<=>` operator would produce; see
`apps.databelt_api.embeddings.search`'s module docstring)."""

from __future__ import annotations

import pytest

from apps.databelt_api.embeddings.client import HashingEmbeddingClient
from apps.databelt_api.embeddings.search import (
    SearchError,
    cosine_similarity,
    nearest_neighbors,
)

_DOCS = {
    "cat_A": "The cat sat on the mat and purred softly",
    "cat_B": "A kitten played with a ball of yarn near the cat",
    "fin_C": "The stock market rallied after strong earnings reports",
    "fin_D": "Investors watched bond yields and stock prices rise sharply today",
    "space_E": "NASA launched a new rocket toward the moon",
    "space_F": "The astronaut conducted a spacewalk near the space station and rocket",
}


def test_similarity_of_identical_vectors_is_one() -> None:
    vec = HashingEmbeddingClient().embed(["cats are great"])[0]
    assert cosine_similarity(vec, vec) == pytest.approx(1.0)


def test_dimension_mismatch_raises() -> None:
    with pytest.raises(SearchError):
        cosine_similarity([1.0, 0.0], [1.0, 0.0, 0.0])


def test_nearest_neighbors_returns_expected_order_for_a_fixture_dataset() -> None:
    client = HashingEmbeddingClient(dimension=256)
    vectors = dict(zip(_DOCS.keys(), client.embed(list(_DOCS.values())), strict=True))
    query_vector = client.embed(["My cat played with a kitten and a ball of yarn"])[0]

    results = nearest_neighbors(query_vector, list(vectors.items()), k=2)

    assert [r.id for r in results] == ["cat_B", "cat_A"]
    assert results[0].similarity > results[1].similarity > 0


def test_k_limits_the_result_count() -> None:
    client = HashingEmbeddingClient(dimension=256)
    vectors = list(zip(_DOCS.keys(), client.embed(list(_DOCS.values())), strict=True))
    results = nearest_neighbors(vectors[0][1], vectors, k=2)
    assert len(results) == 2
