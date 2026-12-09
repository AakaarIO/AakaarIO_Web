"""Governed Delta table operations for the Lakehouse API.

Pure with respect to the database (same split as `medallion`): everything here
takes a table URI plus plain data and talks only to `deltalake` / an
in-process DuckDB. The router owns the catalog rows, runs, audit and lineage.

What this adds over `delta_writer`:
- writes are typed from the registered schema (an all-null column still gets
  its declared type, instead of whatever Arrow happens to infer)
- every commit carries its idempotency key in the Delta commit metadata, so a
  retry after a lost API response is recognised from the table itself
- history, time travel, and promotion (dedupe / filter / aggregate) run on the
  real table, never on a copy held in memory between requests
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Literal

import duckdb
import pyarrow as pa
from deltalake import CommitProperties, DeltaTable, write_deltalake
from deltalake.exceptions import TableNotFoundError

from apps.databelt_api.connectors.base import ColumnSchema

KEY_FIELD = "orion.idempotency_key"
IDENT = re.compile(r"^[a-z][a-z0-9_]{0,62}$")  # also a pydantic pattern (no \Z there); Python callers use fullmatch
COLUMN_IDENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,62}$")  # column names, quoted before use
AGGREGATES = ("count", "sum", "avg", "min", "max", "count_distinct")

_ARROW = {
    "string": pa.string(),
    "integer": pa.int64(),
    "float": pa.float64(),
    "boolean": pa.bool_(),
    "datetime": pa.timestamp("us", tz="UTC"),
}


class LakehouseError(Exception):
    """A write/read/promotion failed for a reason worth showing the user."""


@dataclass(frozen=True, slots=True)
class CommitInfo:
    version: int
    rows: int
    replayed: bool = False  # True: this key was already committed; nothing was written


def arrow_schema(columns: list[ColumnSchema]) -> pa.Schema:
    return pa.schema([pa.field(c.name, _ARROW[c.data_type], nullable=True) for c in columns])


def _ts(value: Any) -> Any:
    if isinstance(value, str):
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=UTC)
    return value


def to_arrow(records: list[dict[str, Any]], columns: list[ColumnSchema]) -> pa.Table:
    dt_cols = [c.name for c in columns if c.data_type == "datetime"]
    if dt_cols:
        records = [{**r, **{k: _ts(r.get(k)) for k in dt_cols}} for r in records]
    return pa.Table.from_pylist(records, schema=arrow_schema(columns))


def exists(uri: str) -> bool:
    try:
        DeltaTable(uri)
    except TableNotFoundError:
        return False
    return True


def find_commit(uri: str, key: str, *, depth: int = 200) -> int | None:
    """The table version a previous write with `key` produced, if any."""
    if not exists(uri):
        return None
    for entry in DeltaTable(uri).history(depth):
        if entry.get(KEY_FIELD) == key:
            return int(entry["version"])
    return None


def write(uri: str, data: pa.Table, *, key: str, mode: Literal["append", "overwrite"], operation: str) -> CommitInfo:
    """Commit `data` under idempotency `key`. A key already in the table's
    history is a replay: nothing is written and the original version returns."""
    previous = find_commit(uri, key)
    if previous is not None:
        return CommitInfo(version=previous, rows=0, replayed=True)
    try:
        write_deltalake(uri, data, mode=mode, schema_mode="merge" if mode == "append" else "overwrite",
                        commit_properties=CommitProperties(custom_metadata={KEY_FIELD: key, "orion.operation": operation}))
    except Exception as exc:  # deltalake raises its own hierarchy
        raise LakehouseError(f"Delta commit failed: {exc}") from exc
    return CommitInfo(version=int(DeltaTable(uri).version()), rows=data.num_rows)


def describe(uri: str) -> dict[str, Any]:
    """Columns, row count, version, file count — read from the Delta log."""
    if not exists(uri):
        return {"exists": False, "columns": [], "row_count": 0, "version": None, "files": 0}
    t = DeltaTable(uri)
    schema = pa.schema(t.schema().to_arrow())
    return {"exists": True, "version": int(t.version()), "files": len(t.file_uris()), "row_count": int(t.count()),
            "columns": [{"name": f.name, "data_type": _logical(f.type)} for f in schema]}


def _logical(t: pa.DataType) -> str:
    if pa.types.is_integer(t):
        return "integer"
    if pa.types.is_floating(t) or pa.types.is_decimal(t):
        return "float"
    if pa.types.is_boolean(t):
        return "boolean"
    if pa.types.is_timestamp(t) or pa.types.is_date(t):
        return "datetime"
    return "string"


def history(uri: str, *, limit: int = 50) -> list[dict[str, Any]]:
    if not exists(uri):
        return []
    out = []
    for h in DeltaTable(uri).history(limit):
        ts = h.get("timestamp")
        metrics = h.get("operationMetrics") or {}
        out.append({"version": h.get("version"), "operation": h.get("orion.operation") or h.get("operation"),
                    "delta_operation": h.get("operation"),
                    "timestamp": datetime.fromtimestamp(ts / 1000, UTC).isoformat() if isinstance(ts, (int, float)) else None,
                    "idempotency_key": h.get(KEY_FIELD),
                    "rows_added": metrics.get("num_added_rows") or metrics.get("numOutputRows"),
                    "files_added": metrics.get("num_added_files") or metrics.get("numAddedFiles"),
                    "files_removed": metrics.get("num_removed_files") or metrics.get("numRemovedFiles")})
    return out


def read(uri: str, *, version: int | None = None, limit: int | None = None) -> pa.Table:
    """The table (optionally as of `version` — time travel), optionally capped."""
    if not exists(uri):
        raise LakehouseError("This table has no data yet")
    t = DeltaTable(uri)
    if version is not None:
        try:
            t.load_as_version(version)
        except Exception as exc:
            raise LakehouseError(f"Version {version} isn't available: {exc}") from exc
    data = t.to_pyarrow_table()
    return data.slice(0, limit) if limit is not None else data


def _q(name: str) -> str:
    if not COLUMN_IDENT.fullmatch(name):
        raise LakehouseError(f"'{name}' isn't a valid column name")
    return f'"{name}"'


def promotion_sql(columns: list[str], spec: dict[str, Any]) -> str:
    """SQL (over relation `src`) for a promotion spec. Every identifier is
    checked against the source's real columns and quoted — nothing user-typed
    reaches the engine as SQL.

        {"dedupe_on": ["order_id"], "order_by": "updated_at",   # keep latest per key
         "drop_nulls": ["email"],
         "group_by": ["country"], "metrics": [{"fn": "sum", "column": "amount", "as": "revenue"}]}
    """
    known = set(columns)

    def col(c: str) -> str:
        if c not in known:
            raise LakehouseError(f"unknown column '{c}'")
        return _q(c)

    where = " AND ".join(f"{col(c)} IS NOT NULL" for c in spec.get("drop_nulls") or [])
    base = "SELECT * FROM src" + (f" WHERE {where}" if where else "")
    dedupe = spec.get("dedupe_on") or []
    if dedupe:
        order = spec.get("order_by")
        order_sql = f"{col(order)} DESC NULLS LAST" if order else "1"
        keys = ", ".join(col(c) for c in dedupe)
        base = f"SELECT * EXCLUDE (_rn) FROM (SELECT *, row_number() OVER (PARTITION BY {keys} ORDER BY {order_sql}) AS _rn FROM ({base})) WHERE _rn = 1"
    group = spec.get("group_by") or []
    metrics = spec.get("metrics") or []
    group_cols = [col(c) for c in group]
    if not group and not metrics:
        return base
    if not metrics:
        raise LakehouseError("an aggregation needs at least one metric")
    parts = list(group_cols)
    for m in metrics:
        fn = str(m.get("fn", "")).lower()
        if fn not in AGGREGATES:
            raise LakehouseError(f"metric function must be one of {', '.join(AGGREGATES)}")
        alias = _q(str(m.get("as") or f"{fn}_{m.get('column') or 'rows'}"))
        target = m.get("column")
        if fn == "count" and not target:
            parts.append(f"count(*) AS {alias}")
        elif fn == "count_distinct":
            parts.append(f"count(DISTINCT {col(target)}) AS {alias}")
        else:
            parts.append(f"{fn}({col(target)}) AS {alias}")
    group_sql = f" GROUP BY {', '.join(group_cols)}" if group else ""
    return f"SELECT {', '.join(parts)} FROM ({base}){group_sql}"


def transform(source: pa.Table, spec: dict[str, Any]) -> pa.Table:
    sql = promotion_sql(source.column_names, spec)
    con = duckdb.connect(":memory:")
    try:
        con.execute("SET TimeZone = 'UTC'")
        con.execute("SET enable_external_access = false")
        con.execute("SET lock_configuration = true")
        con.register("src", source)
        return con.execute(sql).to_arrow_table()
    except duckdb.Error as exc:
        raise LakehouseError(f"promotion failed: {exc}") from exc
    finally:
        con.close()


def compact(uri: str) -> dict[str, Any]:
    t = DeltaTable(uri)
    before = len(t.file_uris())
    rows_before = int(t.count())
    t.optimize.compact()
    after = DeltaTable(uri)
    if int(after.count()) != rows_before:
        raise LakehouseError("compaction changed the row count — refusing to report success")
    return {"files_before": before, "files_after": len(after.file_uris()), "rows": rows_before, "version": int(after.version())}


__all__ = ["AGGREGATES", "COLUMN_IDENT", "IDENT", "CommitInfo", "LakehouseError", "arrow_schema", "compact", "describe", "exists", "find_commit",
           "history", "promotion_sql", "read", "to_arrow", "transform", "write"]
