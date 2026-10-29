"""Turns a `MetricDefinition` (plus optional dimensions/filters a caller
asks for) into a SQL string any `WarehouseAdapter.execute_query` can run.

Pure: no adapter, no DB — the same "compile, don't execute" separation
`apps.databelt_api.pipelines.dag` and `quality.engine` keep, so the
compiled SQL is independently testable without a Warehouse at all.

Identifiers are validated (alnum/underscore only) rather than quoted,
deliberately: the compiled SQL must run unmodified against both the
DuckDB and ClickHouse adapters, whose identifier-quoting syntax differs
(`"..."` vs `` `...` ``) — a bare, validated identifier is valid in both.
"""

from __future__ import annotations

import math
import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from apps.databelt_api.semantic.registry import Aggregation, MetricDefinition

_IDENTIFIER = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*\Z")

_AGGREGATION_SQL: dict[Aggregation, str] = {
    "SUM": "SUM({col})",
    "COUNT": "COUNT({col})",
    "AVG": "AVG({col})",
    "COUNT_DISTINCT": "COUNT(DISTINCT {col})",
}


class CompileError(Exception):
    """An invalid identifier or unsupported aggregation was requested."""


OPERATORS = ("=", "!=", "<", "<=", ">", ">=", "in", "not in", "is null", "is not null")


@dataclass(frozen=True, slots=True)
class Filter:
    """A caller's filter: one of the metric's dimensions, an operator, a value.
    Never SQL — the value is rendered as a literal by the warehouse adapter."""

    column: str
    op: str
    value: Any = None


def standard_literal(value: Any) -> str:
    """ANSI literal: strings single-quoted with '' doubling (DuckDB, Postgres)."""
    if value is None:
        return "NULL"
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if not math.isfinite(value):
            raise CompileError("filter values must be finite numbers")
        return repr(value)
    if isinstance(value, str):
        if "\x00" in value:
            raise CompileError("filter values can't contain NUL")
        return "'" + value.replace("'", "''") + "'"
    raise CompileError(f"unsupported filter value type {type(value).__name__}")


def _predicate(f: Filter, allowed: set[str], literal: Callable[[Any], str]) -> str:
    if f.column not in allowed:
        raise CompileError(f"can only filter on the metric's dimensions ({', '.join(sorted(allowed)) or 'none'}), not '{f.column}'")
    col = _validate_identifier(f.column)
    op = (f.op or "").strip().lower()
    if op not in OPERATORS:
        raise CompileError(f"operator must be one of {', '.join(OPERATORS)}")
    if op in ("is null", "is not null"):
        return f"{col} {op.upper()}"
    if op in ("in", "not in"):
        if not isinstance(f.value, list) or not 1 <= len(f.value) <= 500:
            raise CompileError(f"'{op}' needs a list of 1–500 values")
        return f"{col} {op.upper()} ({', '.join(literal(v) for v in f.value)})"
    if isinstance(f.value, list):
        raise CompileError(f"'{op}' needs a single value")
    return f"{col} {op} {literal(f.value)}"


def _validate_identifier(value: str) -> str:
    if not _IDENTIFIER.match(value):
        raise CompileError(f"invalid identifier: {value!r}")
    return value


def compile_metric_query(
    metric: MetricDefinition,
    *,
    dimensions: list[str] | None = None,
    filters: list[Filter] | None = None,
    literal: Callable[[Any], str] = standard_literal,
) -> str:
    """`dimensions` must be a subset of `metric.dimensions` — a caller
    cannot GROUP BY a column the metric's author did not allow, the same
    "the definition, not the caller, controls what's queryable" idea
    global_rule 7 applies to user-submitted SQL. `filters` are structured
    (column, operator, value) on the metric's dimensions, ANDed on top of the
    metric's own; values are rendered by the adapter's `literal`, never
    spliced in as SQL (SEC-002 — they used to be raw SQL fragments).
    """
    requested_dims = dimensions or []
    unknown = set(requested_dims) - set(metric.dimensions)
    if unknown:
        raise CompileError(f"'{metric.name}' has no dimension(s): {sorted(unknown)}")

    agg_template = _AGGREGATION_SQL.get(metric.aggregation)
    if agg_template is None:
        raise CompileError(f"unsupported aggregation '{metric.aggregation}'")

    table = ".".join(
        _validate_identifier(part) for part in (metric.database, metric.schema, metric.table)
    )
    measure_col = _validate_identifier(metric.measure_column)
    dims = [_validate_identifier(d) for d in requested_dims]

    select_parts = [*dims, f"{agg_template.format(col=measure_col)} AS value"]
    sql = f"SELECT {', '.join(select_parts)} FROM {table}"

    allowed = set(metric.dimensions)
    predicates = list(metric.filters) + [_predicate(f, allowed, literal) for f in filters or []]
    if predicates:
        sql += " WHERE " + " AND ".join(f"({p})" for p in predicates)

    if dims:
        sql += " GROUP BY " + ", ".join(dims)

    return sql


__all__ = ["OPERATORS", "CompileError", "Filter", "compile_metric_query", "standard_literal"]
