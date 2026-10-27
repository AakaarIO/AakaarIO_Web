"""Thin, pure wrapper around `deltalake.write_deltalake`/`DeltaTable`.

Kept as a single narrow surface — `write_records`/`read_records`/
`table_exists` — so every caller (medallion promotion, ingestion, tests)
goes through the same two functions rather than each learning
`deltalake`'s own API, mirroring how `Connector` is the one seam between
this codebase and a source's native driver.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

import pyarrow as pa
from deltalake import DeltaTable, write_deltalake
from deltalake.exceptions import TableNotFoundError

WriteMode = Literal["append", "overwrite"]


class DeltaWriteError(Exception):
    """Wraps a `deltalake` failure (e.g. a schema mismatch on append)."""


@dataclass(frozen=True, slots=True)
class DeltaWriteResult:
    rows_written: int
    table_uri: str


def write_records(
    table_uri: str, records: list[dict[str, Any]], *, mode: WriteMode = "append"
) -> DeltaWriteResult:
    """Write a batch of records to the Delta table at `table_uri`, creating
    it on the first write. An empty batch is a no-op (nothing to infer a
    schema from, same reasoning as `quality.checks.check_custom_sql`)."""
    if not records:
        return DeltaWriteResult(rows_written=0, table_uri=table_uri)

    table = pa.Table.from_pylist(records)
    try:
        write_deltalake(table_uri, table, mode=mode)
    except Exception as exc:  # deltalake raises its own exception hierarchy
        raise DeltaWriteError(f"failed writing to '{table_uri}': {exc}") from exc
    return DeltaWriteResult(rows_written=len(records), table_uri=table_uri)


def read_records(table_uri: str) -> list[dict[str, Any]]:
    """Read every row currently in the table. Returns `[]` for a table that
    does not exist yet, rather than raising — a not-yet-ingested dataset is
    a legitimate, empty starting state for a Silver/Gold promotion."""
    if not table_exists(table_uri):
        return []
    return DeltaTable(table_uri).to_pyarrow_table().to_pylist()  # type: ignore[no-any-return]


def table_exists(table_uri: str) -> bool:
    try:
        DeltaTable(table_uri)
    except TableNotFoundError:
        return False
    return True


__all__ = [
    "DeltaWriteError",
    "DeltaWriteResult",
    "WriteMode",
    "read_records",
    "table_exists",
    "write_records",
]
