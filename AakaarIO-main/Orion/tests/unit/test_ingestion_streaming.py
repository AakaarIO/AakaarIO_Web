"""CsvConnector.read_chunks — bounded-memory streaming (global_rule 8).

Acceptance: ingesting a synthetic multi-hundred-thousand-row CSV completes
with a bounded peak memory footprint, verified with a real memory profiler
(`tracemalloc`), not merely "it finished".
"""

from __future__ import annotations

import csv
import tracemalloc
from pathlib import Path

import pytest

from apps.databelt_api.connectors.base import ColumnSchema
from apps.databelt_api.connectors.csv_connector import CsvConnector

ROW_COUNT = 300_000
CHUNK_SIZE = 1_000

#: A generous ceiling: one chunk's worth of dict rows is on the order of a
#: few hundred KB; this leaves ample headroom for interpreter/reader
#: overhead while still failing hard if the connector regresses to loading
#: the whole 300k-row file at once (which would run into tens of MB).
MAX_PEAK_BYTES = 8 * 1024 * 1024  # 8 MiB


@pytest.fixture(scope="module")
def large_csv(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """A real multi-hundred-thousand-row CSV, generated once per module
    (not per test) since writing it dominates suite time otherwise."""
    path = tmp_path_factory.mktemp("ingestion") / "large.csv"
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["id", "email", "score", "active"])
        for i in range(ROW_COUNT):
            writer.writerow([i, f"user{i}@example.com", i % 101, i % 2 == 0])
    return path


def test_row_count_is_correct(large_csv: Path) -> None:
    """Sanity check the fixture and the chunking math before trusting the
    memory assertion below."""
    connector = CsvConnector(file_path=str(large_csv))
    total = sum(batch.records_in_batch for batch in connector.read_chunks(chunk_size=CHUNK_SIZE))
    assert total == ROW_COUNT


def test_every_chunk_is_at_most_chunk_size(large_csv: Path) -> None:
    connector = CsvConnector(file_path=str(large_csv))
    batches = list(connector.read_chunks(chunk_size=CHUNK_SIZE))

    assert len(batches) == ROW_COUNT // CHUNK_SIZE  # divides evenly for this fixture
    assert all(batch.records_in_batch <= CHUNK_SIZE for batch in batches)
    assert [batch.batch_index for batch in batches] == list(range(len(batches)))


def test_peak_memory_stays_bounded_regardless_of_file_size(large_csv: Path) -> None:
    """The actual acceptance criterion: measure real peak memory with
    tracemalloc while streaming every one of the 300k rows, and assert it
    stayed near one-chunk-sized rather than growing with the file."""
    connector = CsvConnector(file_path=str(large_csv))

    tracemalloc.start()
    try:
        rows_seen = 0
        for batch in connector.read_chunks(chunk_size=CHUNK_SIZE):
            rows_seen += batch.records_in_batch
            # Do NOT retain `batch` across iterations — that would be the
            # test accidentally doing the unbounded-memory thing itself.
        _current, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()

    assert rows_seen == ROW_COUNT
    assert peak < MAX_PEAK_BYTES, (
        f"peak traced memory {peak:,} bytes exceeded the {MAX_PEAK_BYTES:,}-byte bound — "
        "the connector may have stopped streaming and materialized the file"
    )


def test_start_batch_skips_already_processed_batches(large_csv: Path) -> None:
    """The resume-from-checkpoint primitive the ingestion worker relies on:
    read_chunks(start_batch=N) must not re-yield batches 0..N-1."""
    connector = CsvConnector(file_path=str(large_csv))
    total_batches = ROW_COUNT // CHUNK_SIZE

    resumed = list(connector.read_chunks(chunk_size=CHUNK_SIZE, start_batch=total_batches - 3))
    assert [batch.batch_index for batch in resumed] == [
        total_batches - 3,
        total_batches - 2,
        total_batches - 1,
    ]


def test_start_batch_beyond_the_end_yields_nothing(large_csv: Path) -> None:
    connector = CsvConnector(file_path=str(large_csv))
    total_batches = ROW_COUNT // CHUNK_SIZE
    assert list(connector.read_chunks(chunk_size=CHUNK_SIZE, start_batch=total_batches + 10)) == []


# ── schema discovery and connection test (small file, no memory assertion) ─


@pytest.fixture
def small_csv(tmp_path: Path) -> Path:
    path = tmp_path / "small.csv"
    path.write_text(
        "id,name,score,active\n1,Ada,95,true\n2,Grace,88,false\n3,Linus,,true\n",
        encoding="utf-8",
    )
    return path


def test_test_connection_ok_for_a_readable_file(small_csv: Path) -> None:
    result = CsvConnector(file_path=str(small_csv)).test_connection()
    assert result.ok is True


def test_test_connection_fails_for_a_missing_file(tmp_path: Path) -> None:
    result = CsvConnector(file_path=str(tmp_path / "does-not-exist.csv")).test_connection()
    assert result.ok is False
    assert result.message


def test_discover_schema_infers_types(small_csv: Path) -> None:
    columns = CsvConnector(file_path=str(small_csv)).discover_schema()
    by_name = {column.name: column for column in columns}

    assert by_name["id"] == ColumnSchema(name="id", data_type="integer", nullable=False)
    assert by_name["name"].data_type == "string"
    assert by_name["score"].data_type == "integer"
    assert by_name["score"].nullable is True  # Linus's row has an empty score
    assert by_name["active"].data_type == "boolean"


def test_discover_schema_on_empty_file_raises(tmp_path: Path) -> None:
    from apps.databelt_api.connectors.base import ConnectorError

    path = tmp_path / "empty.csv"
    path.write_text("", encoding="utf-8")
    with pytest.raises(ConnectorError):
        CsvConnector(file_path=str(path)).discover_schema()
