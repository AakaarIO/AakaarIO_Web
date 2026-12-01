"""Storage footprint and the maintenance operations behind Storage & Optimize.

Pure with respect to the database (the router owns runs, audit and the
catalog), and every number comes from the table itself:

- `footprint`  — files, bytes and small files from the Delta log's add
                 actions (works for local paths and object stores alike)
- `vacuum`     — physically delete data files no current version needs,
                 older than the retention window. Dry run first; it limits
                 time travel, so it is the destructive one.
- `retention`  — delete rows older than a cutoff on a datetime column
                 (a new Delta version: the deleted rows stay recoverable by
                 time travel until a later vacuum removes the files)

Estimates (dry runs) and measured results are returned separately so the UI
never presents one as the other.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from datetime import datetime
from typing import Any

import pyarrow as pa
import pyarrow.compute as pc
from deltalake import DeltaTable

from apps.databelt_api.lakehouse.tables import COLUMN_IDENT, LakehouseError, exists

SMALL_FILE_BYTES = 8 * 1024 * 1024
MIN_VACUUM_HOURS = 168  # 7 days: never vacuum away the recent time-travel window


@dataclass(frozen=True, slots=True)
class Footprint:
    exists: bool
    version: int | None
    files: int
    bytes: int
    small_files: int
    rows: int

    @property
    def needs_compaction(self) -> bool:
        return self.small_files > 1

    def to_dict(self) -> dict[str, Any]:
        return {"exists": self.exists, "version": self.version, "files": self.files, "bytes": self.bytes,
                "small_files": self.small_files, "rows": self.rows, "needs_compaction": self.needs_compaction}


def footprint(uri: str, *, small_file_bytes: int = SMALL_FILE_BYTES) -> Footprint:
    if not exists(uri):
        return Footprint(False, None, 0, 0, 0, 0)
    t = DeltaTable(uri)
    actions = pa.table(t.get_add_actions(flatten=True)).to_pydict()  # arro3 → pyarrow
    sizes = [int(x) for x in actions.get("size_bytes", [])]
    rows = sum(int(x or 0) for x in actions.get("num_records", [])) if actions.get("num_records") else int(t.count())
    return Footprint(True, int(t.version()), len(sizes), sum(sizes), sum(1 for s in sizes if s < small_file_bytes), rows)


def _local_size(uri: str, rel: str) -> int:
    path = rel if os.path.isabs(rel) else os.path.join(uri, rel)
    try:
        return os.path.getsize(path)
    except OSError:
        return 0


def vacuum(uri: str, *, retention_hours: int, dry_run: bool) -> dict[str, Any]:
    """Files no version within `retention_hours` needs. Dry run lists them;
    otherwise deletes them and re-reads the table to prove it still opens."""
    if retention_hours < MIN_VACUUM_HOURS:
        raise LakehouseError(f"retention must be at least {MIN_VACUUM_HOURS} hours (7 days)")
    if not exists(uri):
        raise LakehouseError("This table has no data yet")
    t = DeltaTable(uri)
    rows_before = int(t.count())
    files = t.vacuum(retention_hours=retention_hours, dry_run=True, enforce_retention_duration=True)
    reclaim = sum(_local_size(uri, f) for f in files)
    if dry_run:
        return {"dry_run": True, "files": len(files), "bytes": reclaim, "sample": files[:20]}
    deleted = t.vacuum(retention_hours=retention_hours, dry_run=False, enforce_retention_duration=True)
    after = DeltaTable(uri)
    if int(after.count()) != rows_before:
        raise LakehouseError("vacuum changed the current row count — refusing to report success")
    return {"dry_run": False, "files": len(deleted), "bytes": reclaim, "rows": rows_before, "version": int(after.version())}


def _cutoff(value: str) -> datetime:
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise LakehouseError("cutoff must be an ISO date or date-time, e.g. 2026-01-01") from exc


def retention(uri: str, *, column: str, cutoff: str, dry_run: bool) -> dict[str, Any]:
    """Rows where `column` < `cutoff`. The predicate is built from a checked
    column name and a parsed timestamp — never from caller text."""
    if not COLUMN_IDENT.fullmatch(column):
        raise LakehouseError(f"'{column}' isn't a valid column name")
    when = _cutoff(cutoff)
    if not exists(uri):
        raise LakehouseError("This table has no data yet")
    t = DeltaTable(uri)
    data = t.to_pyarrow_table()
    if column not in data.column_names:
        raise LakehouseError(f"unknown column '{column}'")
    col = data.column(column)
    if not str(col.type).startswith("timestamp") and str(col.type) not in ("date32[day]", "date64[ms]"):
        raise LakehouseError(f"'{column}' isn't a date/time column")
    if when.tzinfo is None and getattr(col.type, "tz", None):
        from datetime import UTC
        when = when.replace(tzinfo=UTC)
    matching = int(pc.sum(pc.less(col, pa.scalar(when, type=col.type))).as_py() or 0)
    total = data.num_rows
    if dry_run:
        return {"dry_run": True, "rows_matching": matching, "rows_total": total}
    if matching == 0:
        return {"dry_run": False, "rows_deleted": 0, "rows_remaining": total, "version": int(t.version())}
    stamp = when.isoformat()
    t.delete(f"{column} < '{stamp}'")
    after = DeltaTable(uri)
    remaining = int(after.count())
    if remaining != total - matching:
        raise LakehouseError(f"expected {total - matching} rows to remain, found {remaining}")
    return {"dry_run": False, "rows_deleted": matching, "rows_remaining": remaining, "version": int(after.version())}


__all__ = ["MIN_VACUUM_HOURS", "SMALL_FILE_BYTES", "Footprint", "footprint", "retention", "vacuum"]
