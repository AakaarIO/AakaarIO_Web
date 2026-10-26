"""Storage & Optimize: small-file detection, compaction, TTL retention —
Phase 6's second and third acceptance criteria, proven directly against a
real local Delta table (`deltalake`'s own engine, no server involved)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

from apps.databelt_api.lakehouse.delta_writer import read_records, write_records
from apps.databelt_api.lakehouse.optimize import apply_retention, compact_table, detect_small_files


def _uri(tmp_path: Path, name: str) -> str:
    return str(tmp_path / name).replace("\\", "/")


def test_detect_small_files_counts_files_under_threshold(tmp_path: Path) -> None:
    uri = _uri(tmp_path, "many_small")
    for i in range(12):
        write_records(uri, [{"id": i}])

    report = detect_small_files(uri, threshold_bytes=8 * 1024 * 1024)
    assert report.total_files == 12
    assert report.small_files == 12
    assert report.needs_compaction is True


def test_compaction_reduces_file_count_with_byte_identical_data(tmp_path: Path) -> None:
    uri = _uri(tmp_path, "many_small")
    for i in range(20):
        write_records(uri, [{"id": i, "value": i * 2}])

    before_rows = sorted(read_records(uri), key=lambda r: r["id"])
    result = compact_table(uri)

    assert result.files_before == 20
    assert result.files_after < result.files_before
    assert result.data_unchanged is True

    after_rows = sorted(read_records(uri), key=lambda r: r["id"])
    assert before_rows == after_rows


def test_compaction_of_an_already_compact_table_is_a_noop_on_data(tmp_path: Path) -> None:
    uri = _uri(tmp_path, "single_file")
    write_records(uri, [{"id": 1}, {"id": 2}, {"id": 3}])

    result = compact_table(uri)
    assert result.data_unchanged is True
    assert result.rows_after == 3


def test_retention_removes_rows_past_ttl_and_keeps_rows_within_ttl(tmp_path: Path) -> None:
    uri = _uri(tmp_path, "retained")
    now = datetime.now(UTC)
    write_records(
        uri,
        [
            {"id": 1, "created_at": (now - timedelta(days=40)).isoformat()},
            {"id": 2, "created_at": (now - timedelta(days=5)).isoformat()},
        ],
    )

    cutoff = (now - timedelta(days=30)).isoformat()
    result = apply_retention(uri, ttl_column="created_at", cutoff_iso=cutoff)

    assert result.rows_deleted == 1
    assert result.rows_remaining == 1
    remaining = read_records(uri)
    assert [r["id"] for r in remaining] == [2]


def test_retention_with_nothing_past_ttl_deletes_nothing(tmp_path: Path) -> None:
    uri = _uri(tmp_path, "fresh")
    now = datetime.now(UTC)
    write_records(uri, [{"id": 1, "created_at": now.isoformat()}])

    cutoff = (now - timedelta(days=30)).isoformat()
    result = apply_retention(uri, ttl_column="created_at", cutoff_iso=cutoff)

    assert result.rows_deleted == 0
    assert result.rows_remaining == 1
