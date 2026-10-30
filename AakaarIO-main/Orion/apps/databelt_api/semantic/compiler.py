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

import re

from apps.databelt_api.semantic.registry import Aggregation, MetricDefinition

_IDENTIFIER = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")

_AGGREGATION_SQL: dict[Aggregation, str] = {
    "SUM": "SUM({col})",
    "COUNT": "COUNT({col})",
    "AVG": "AVG({col})",
    "COUNT_DISTINCT": "COUNT(DISTINCT {col})",
}


class CompileError(Exception):
    """An invalid identifier or unsupported aggregation was requested."""


def _validate_identifier(value: str) -> str:
    if not _IDENTIFIER.match(value):
        raise CompileError(f"invalid identifier: {value!r}")
    return value


def compile_metric_query(
    metric: MetricDefinition,
    *,
    dimensions: list[str] | None = None,
    extra_filters: list[str] | None = None,
) -> str:
    """`dimensions` must be a subset of `metric.dimensions` — a caller
    cannot GROUP BY a column the metric's author did not allow, the same
    "the definition, not the caller, controls what's queryable" idea
    global_rule 7 applies to user-submitted SQL. `extra_filters` are raw
    SQL predicate fragments ANDed on top of the metric's own — same
    operator-authored trust boundary as `metric.filters` itself.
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

    predicates = list(metric.filters) + list(extra_filters or [])
    if predicates:
        sql += " WHERE " + " AND ".join(f"({p})" for p in predicates)

    if dims:
        sql += " GROUP BY " + ", ".join(dims)

    return sql


__all__ = ["CompileError", "compile_metric_query"]
