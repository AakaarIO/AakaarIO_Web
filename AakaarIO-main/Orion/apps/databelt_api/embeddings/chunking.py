"""Word-count sliding-window chunking — pure, no model/DB involved."""

from __future__ import annotations


def chunk_text(text: str, *, chunk_size: int = 200, overlap: int = 20) -> list[str]:
    """Split `text` into overlapping chunks of at most `chunk_size` words.

    A short document (fewer words than `chunk_size`) becomes exactly one
    chunk, not zero — always chunk something embeddable out of any
    non-empty input.
    """
    if chunk_size <= 0:
        raise ValueError("chunk_size must be positive")
    if overlap < 0 or overlap >= chunk_size:
        raise ValueError("overlap must be non-negative and smaller than chunk_size")

    words = text.split()
    if not words:
        return []

    chunks = []
    start = 0
    step = chunk_size - overlap
    while start < len(words):
        chunk_words = words[start : start + chunk_size]
        chunks.append(" ".join(chunk_words))
        if start + chunk_size >= len(words):
            break
        start += step
    return chunks


__all__ = ["chunk_text"]
