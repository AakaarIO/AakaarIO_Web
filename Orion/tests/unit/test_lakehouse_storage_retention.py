"""Retention (storage.retention) on column names as real data has them, e.g. CreatedAt."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from apps.databelt_api.lakehouse import storage
from apps.databelt_api.lakehouse.delta_writer import read_records, write_records
from apps.databelt_api.lakehouse.tables import LakehouseError


def _table(tmp_path: Path, column: str) -> str:
    uri = str(tmp_path / "events")
    now = datetime.now(UTC)
    write_records(
        uri,
        [
            {"id": 1, column: now - timedelta(days=40), "created_at": now},
            {"id": 2, column: now - timedelta(days=5), "created_at": now},
        ],
    )
    return uri


@pytest.mark.parametrize(
    "column", ["CreatedAt", "event_time", "LastSeenUTC", "date", "timestamp", "order"]
)
def test_retention_deletes_by_the_named_column_whatever_its_case(
    tmp_path: Path, column: str
) -> None:
    uri = _table(tmp_path, column)
    cutoff = (datetime.now(UTC) - timedelta(days=30)).isoformat()

    preview = storage.retention(uri, column=column, cutoff=cutoff, dry_run=True)
    assert (preview["rows_matching"], preview["rows_total"]) == (1, 2)

    result = storage.retention(uri, column=column, cutoff=cutoff, dry_run=False)
    assert result["rows_deleted"] == 1
    assert [r["id"] for r in read_records(uri)] == [2]


@pytest.mark.parametrize("bad", ['x"; DROP TABLE t; --', "a b", "1abc", ""])
def test_retention_refuses_unsafe_column_names(tmp_path: Path, bad: str) -> None:
    uri = _table(tmp_path, "CreatedAt")
    with pytest.raises(LakehouseError):
        storage.retention(uri, column=bad, cutoff=datetime.now(UTC).isoformat(), dry_run=False)
