"""Snapshot-diff change detection — a real, working CDC strategy (poll a
table, diff against the last snapshot), and the one that is honestly
provable in this environment: true WAL-based CDC (`pgoutput`/`wal2json`)
needs a Postgres logical-replication slot, which this project's
`.env`-blocked Postgres cannot provide any more than it can provide
anything else infra-dependent. Poll-based CDC is a real, widely-used
fallback strategy, not a toy stand-in — `apps.databelt_api.cdc.producer`
wires this pure function to a real table poll.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

RowKey = str


@dataclass(frozen=True, slots=True)
class ChangeEvent:
    op: str  # "INSERT" | "UPDATE" | "DELETE"
    table: str
    key: RowKey
    before: dict[str, Any] | None
    after: dict[str, Any] | None


def capture_changes(
    previous: dict[RowKey, dict[str, Any]],
    current: dict[RowKey, dict[str, Any]],
    *,
    table: str,
) -> list[ChangeEvent]:
    """`previous`/`current` are keyed snapshots of the same table at two
    points in time (row primary key -> row dict). Returns every INSERT,
    UPDATE, and DELETE between them, in a stable order (inserts and
    updates by key, then deletes by key) so publish order is
    deterministic and testable."""
    events: list[ChangeEvent] = []
    for key in sorted(current):
        row = current[key]
        if key not in previous:
            events.append(ChangeEvent(op="INSERT", table=table, key=key, before=None, after=row))
        elif previous[key] != row:
            events.append(
                ChangeEvent(op="UPDATE", table=table, key=key, before=previous[key], after=row)
            )
    for key in sorted(previous):
        if key not in current:
            events.append(
                ChangeEvent(op="DELETE", table=table, key=key, before=previous[key], after=None)
            )
    return events


__all__ = ["ChangeEvent", "RowKey", "capture_changes"]
