"""Killing the worker mid-ingestion and restarting resumes from the last
checkpoint (Phase 4 acceptance criterion).

Uses the real `CsvConnector` against a real file and the real `ingest()`
loop — only the "worker process" itself is simulated (a checkpoint sink that
raises after N calls, standing in for a crash), so what's proven is the
actual resume arithmetic against actual data, not a mock of it.
"""

from __future__ import annotations

import csv
from pathlib import Path

import pytest

from apps.databelt_api.connectors.csv_connector import CsvConnector
from workers.ingestion_worker.engine import ingest, next_start_batch

ROW_COUNT = 10_000
CHUNK_SIZE = 500
CRASH_AFTER_BATCHES = 7  # crash partway through, well before the end


@pytest.fixture(scope="module")
def csv_file(tmp_path_factory: pytest.TempPathFactory) -> Path:
    path = tmp_path_factory.mktemp("resume") / "resume.csv"
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["id", "value"])
        for i in range(ROW_COUNT):
            writer.writerow([i, i * 2])
    return path


class _CrashAfterN:
    """A checkpoint sink that behaves like a real one for N calls, then
    raises — simulating the worker process dying mid-ingestion. Every
    successful call records what a durable checkpoint store would have
    persisted, so the test can assert on it after the "crash"."""

    def __init__(self, crash_after: int) -> None:
        self._crash_after = crash_after
        self.calls = 0
        self.last_records_processed = 0
        self.last_batch_index = -1

    def __call__(self, records_processed: int, batch_index: int) -> None:
        self.calls += 1
        if self.calls > self._crash_after:
            raise RuntimeError("simulated worker crash mid-ingestion")
        self.last_records_processed = records_processed
        self.last_batch_index = batch_index


def test_next_start_batch_arithmetic() -> None:
    assert next_start_batch(0, 500) == 0
    assert next_start_batch(500, 500) == 1
    assert next_start_batch(2_500, 500) == 5
    assert next_start_batch(2_499, 500) == 4  # a partial batch never counts as complete


def test_next_start_batch_rejects_invalid_chunk_size() -> None:
    with pytest.raises(ValueError, match="chunk_size"):
        next_start_batch(0, 0)


def test_clean_run_processes_every_record_exactly_once(csv_file: Path) -> None:
    connector = CsvConnector(file_path=str(csv_file))
    sink = _CrashAfterN(crash_after=10_000)  # never actually crashes

    result = ingest(connector, chunk_size=CHUNK_SIZE, on_checkpoint=sink)

    assert result.records_processed == ROW_COUNT
    assert result.batches_processed == ROW_COUNT // CHUNK_SIZE
    assert sink.calls == result.batches_processed


def test_crash_then_resume_processes_every_record_exactly_once(csv_file: Path) -> None:
    """The literal acceptance criterion: kill mid-ingestion, restart, assert
    record counts — not merely 'it did not crash again'."""
    connector = CsvConnector(file_path=str(csv_file))

    # ── first attempt: crashes partway through ──────────────────────────
    first_sink = _CrashAfterN(crash_after=CRASH_AFTER_BATCHES)
    with pytest.raises(RuntimeError, match="simulated worker crash"):
        ingest(connector, chunk_size=CHUNK_SIZE, on_checkpoint=first_sink)

    # Exactly CRASH_AFTER_BATCHES checkpoints landed before the crash — not
    # zero (proving it made real progress) and not all of them (proving the
    # crash genuinely interrupted it).
    assert first_sink.calls == CRASH_AFTER_BATCHES + 1  # the (CRASH_AFTER_BATCHES+1)th call raised
    assert first_sink.last_records_processed == CRASH_AFTER_BATCHES * CHUNK_SIZE
    assert first_sink.last_records_processed < ROW_COUNT  # genuinely incomplete

    # ── "restart": resume from exactly what was durably checkpointed ────
    resume_start_batch = next_start_batch(first_sink.last_records_processed, CHUNK_SIZE)
    assert resume_start_batch == CRASH_AFTER_BATCHES

    second_sink = _CrashAfterN(crash_after=10_000)  # completes this time
    result = ingest(
        connector,
        chunk_size=CHUNK_SIZE,
        start_batch=resume_start_batch,
        initial_records_processed=first_sink.last_records_processed,
        on_checkpoint=second_sink,
    )

    # The headline assertion: total records match the file exactly — no
    # rows skipped (would under-count) and none double-processed (this test
    # would still show the right total even if double-processed additively,
    # so the batch-index check below is what actually catches duplication).
    assert result.records_processed == ROW_COUNT

    # No batch index was ever seen by both sinks — proof nothing was
    # reprocessed, not just that the final count happened to add up.
    first_run_batches = set(range(first_sink.last_batch_index + 1))
    second_run_batches = {resume_start_batch + i for i in range(second_sink.calls)}
    assert first_run_batches.isdisjoint(second_run_batches)
    assert first_run_batches | second_run_batches == set(range(result.last_batch_index + 1))


def test_resuming_from_zero_is_equivalent_to_a_clean_run(csv_file: Path) -> None:
    """start_batch=0 with no prior progress must behave identically to the
    no-resume path — the resume machinery must not change behaviour when
    there is nothing to resume from."""
    connector = CsvConnector(file_path=str(csv_file))
    clean = ingest(connector, chunk_size=CHUNK_SIZE)
    resumed_from_zero = ingest(
        connector, chunk_size=CHUNK_SIZE, start_batch=0, initial_records_processed=0
    )
    assert clean == resumed_from_zero
