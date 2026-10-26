from __future__ import annotations

from datetime import UTC, datetime

from shared.logs.filter import LogRecord, filter_entries


def _record(**overrides: object) -> LogRecord:
    base: LogRecord = {
        "id": "1",
        "run_id": None,
        "level": "INFO",
        "message": "hello",
        "created_at": datetime(2026, 1, 1, tzinfo=UTC),
    }
    base.update(overrides)  # type: ignore[typeddict-item]
    return base


def test_filters_by_run_id() -> None:
    records = [_record(id="1", run_id="r1"), _record(id="2", run_id="r2")]
    result = filter_entries(records, run_id="r1")
    assert [r["id"] for r in result] == ["1"]


def test_filters_by_level() -> None:
    records = [_record(id="1", level="INFO"), _record(id="2", level="ERROR")]
    result = filter_entries(records, level="ERROR")
    assert [r["id"] for r in result] == ["2"]


def test_filters_by_date_range() -> None:
    records = [
        _record(id="1", created_at=datetime(2026, 1, 1, tzinfo=UTC)),
        _record(id="2", created_at=datetime(2026, 6, 1, tzinfo=UTC)),
        _record(id="3", created_at=datetime(2026, 12, 1, tzinfo=UTC)),
    ]
    result = filter_entries(
        records, since=datetime(2026, 3, 1, tzinfo=UTC), until=datetime(2026, 9, 1, tzinfo=UTC)
    )
    assert [r["id"] for r in result] == ["2"]


def test_combined_filters_are_anded() -> None:
    records = [
        _record(id="1", run_id="r1", level="ERROR"),
        _record(id="2", run_id="r1", level="INFO"),
        _record(id="3", run_id="r2", level="ERROR"),
    ]
    result = filter_entries(records, run_id="r1", level="ERROR")
    assert [r["id"] for r in result] == ["1"]


def test_no_filters_returns_everything() -> None:
    records = [_record(id="1"), _record(id="2")]
    assert filter_entries(records) == records
