from __future__ import annotations

import pytest

from apps.databelt_api.embeddings.chunking import chunk_text


def test_short_text_becomes_one_chunk() -> None:
    assert chunk_text("hello world", chunk_size=200, overlap=20) == ["hello world"]


def test_empty_text_produces_no_chunks() -> None:
    assert chunk_text("", chunk_size=10, overlap=2) == []
    assert chunk_text("   ", chunk_size=10, overlap=2) == []


def test_long_text_is_split_with_overlap() -> None:
    words = [f"word{i}" for i in range(25)]
    text = " ".join(words)
    chunks = chunk_text(text, chunk_size=10, overlap=2)
    assert len(chunks) > 1
    # Every word appears in at least one chunk — nothing dropped.
    covered = set(" ".join(chunks).split())
    assert covered == set(words)
    # Consecutive chunks share the configured overlap.
    first_tail = chunks[0].split()[-2:]
    second_head = chunks[1].split()[:2]
    assert first_tail == second_head


def test_rejects_non_positive_chunk_size() -> None:
    with pytest.raises(ValueError, match="chunk_size"):
        chunk_text("some text", chunk_size=0, overlap=0)


def test_rejects_overlap_not_smaller_than_chunk_size() -> None:
    with pytest.raises(ValueError, match="overlap"):
        chunk_text("some text", chunk_size=5, overlap=5)
