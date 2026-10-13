"""The log-query filter predicate, as a pure function over plain dicts —
mirrors exactly what `shared.logs.repository.LogRepository.query`'s SQL
`WHERE` clause does, so the filtering *logic* (which combination of
run_id/level/date-range a record must satisfy) is provable with no
Postgres at all. The repository is the thing that actually runs in
production; this function is what proves its logic is correct.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, TypedDict


class LogRecord(TypedDict, total=False):
    id: str
    run_id: str | None
    level: str
    message: str
    created_at: datetime


def matches(
    record: LogRecord,
    *,
    run_id: str | None = None,
    level: str | None = None,
    since: datetime | None = None,
    until: datetime | None = None,
) -> bool:
    if run_id is not None and record.get("run_id") != run_id:
        return False
    if level is not None and record.get("level") != level:
        return False
    created_at = record.get("created_at")
    if since is not None and (created_at is None or created_at < since):
        return False
    return not (until is not None and (created_at is None or created_at > until))


def filter_entries(records: list[LogRecord], **filters: Any) -> list[LogRecord]:
    return [r for r in records if matches(r, **filters)]


__all__ = ["LogRecord", "filter_entries", "matches"]
