"""The resumable-ingestion core loop, kept independent of Celery and of
`RunService`/the database on purpose.

Why: Phase 4's acceptance criterion — "killing the worker mid-ingestion and
restarting it resumes from the last checkpoint, assert record counts, not
just no crash" — is a claim about *this loop's arithmetic*, not about
Celery or Postgres being reachable. Separating it out means the resume
behaviour can be verified with a real connector against a real file, driven
by a plain Python callback, with no infrastructure at all. `tasks.py` wraps
this with the Celery task boundary and a `RunService`-backed checkpoint sink.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

from apps.databelt_api.connectors.base import Connector

#: A checkpoint sink is called after every chunk with (records_processed_so_far,
#: last_completed_batch_index). Raising from it aborts the run at that point —
#: exactly how a mid-ingestion crash is simulated in tests, and how a real
#: crash (DB write failure, OOM-killed process, ^C) would abort it for real.
CheckpointSink = Callable[[int, int], None]


@dataclass(frozen=True, slots=True)
class IngestionResult:
    records_processed: int
    last_batch_index: int
    batches_processed: int


def next_start_batch(records_processed: int, chunk_size: int) -> int:
    """Given how many records were durably checkpointed, which batch index
    should the next `read_chunks` call resume from?

    Pure arithmetic — every batch before this one is assumed fully
    checkpointed, which holds as long as `chunk_size` does not change
    between the crashed run and the resumed one (the ingestion service is
    responsible for keeping it fixed per Run; see `tasks.py`).
    """
    if chunk_size < 1:
        raise ValueError("chunk_size must be at least 1")
    return records_processed // chunk_size


def ingest(
    connector: Connector,
    *,
    chunk_size: int,
    start_batch: int = 0,
    initial_records_processed: int = 0,
    on_checkpoint: CheckpointSink | None = None,
) -> IngestionResult:
    """Stream `connector` in chunks, calling `on_checkpoint` after each one.

    `start_batch` / `initial_records_processed` let a resumed run pick up
    where a prior, crashed invocation left off: pass
    `next_start_batch(run.records_processed, chunk_size)` and
    `run.records_processed` respectively.

    If `on_checkpoint` raises (a real DB write failure, or a test
    deliberately simulating "the worker died here"), the exception
    propagates — whatever was checkpointed before that point stands, and
    calling `ingest` again with a fresh `start_batch` resumes correctly.
    Records read but not yet checkpointed at the moment of failure are safe
    to re-read: batches are only ever skipped once `on_checkpoint` for them
    has returned successfully.
    """
    records_processed = initial_records_processed
    last_batch_index = start_batch - 1
    batches_processed = 0

    for batch in connector.read_chunks(chunk_size=chunk_size, start_batch=start_batch):
        records_processed += batch.records_in_batch
        last_batch_index = batch.batch_index
        batches_processed += 1
        if on_checkpoint is not None:
            on_checkpoint(records_processed, last_batch_index)

    return IngestionResult(
        records_processed=records_processed,
        last_batch_index=last_batch_index,
        batches_processed=batches_processed,
    )


__all__ = ["CheckpointSink", "IngestionResult", "ingest", "next_start_batch"]
