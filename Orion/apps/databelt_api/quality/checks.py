"""The nine quality check types, each a pure function over an in-memory
batch of records (`list[dict[str, Any]]` — the same shape `RecordBatch
.records` from the ingestion connectors already uses, so a quality node can
run directly against a batch an upstream ingestion/transform node produced).

Every check returns a `CheckResult`: which row indices failed, not just a
pass/fail count — that is what lets the QUARANTINE policy (in
`apps.databelt_api.quality.engine`) split good rows from bad ones rather
than merely reporting a number.

global_rule 7: `custom_sql` is the one check that runs arbitrary
user-authored SQL. It only ever runs inside DuckDB's in-process, in-memory
engine against the batch already loaded into this worker — no network, no
file access, no connection to any real database — and this module only ever
executes inside the Celery worker, never inside FastAPI.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

import pyarrow as pa


class QualityCheckError(Exception):
    """A check's own config was invalid (e.g. a bad regex) — distinct from
    the check finding failing rows, which is a normal `CheckResult`."""


@dataclass(frozen=True, slots=True)
class CheckResult:
    passed_count: int
    failed_count: int
    failed_row_indices: list[int] = field(default_factory=list)

    @property
    def total(self) -> int:
        return self.passed_count + self.failed_count

    @property
    def pass_rate(self) -> float:
        return 1.0 if self.total == 0 else self.passed_count / self.total


def _fail(total: int, failed_indices: Sequence[int]) -> CheckResult:
    failed = sorted(set(failed_indices))
    return CheckResult(
        passed_count=total - len(failed), failed_count=len(failed), failed_row_indices=failed
    )


# ── individual checks ───────────────────────────────────────────────────


def _blank(value: Any) -> bool:
    """Missing, or a string with nothing but whitespace (" " is not a value)."""
    return value is None or (isinstance(value, str) and not value.strip())


def check_null(records: list[dict[str, Any]], *, column: str) -> CheckResult:
    failed = [i for i, row in enumerate(records) if _blank(row.get(column))]
    return _fail(len(records), failed)


def check_duplicate(records: list[dict[str, Any]], *, columns: list[str]) -> CheckResult:
    """Every row after the first occurrence of a given key combination
    fails — the first occurrence is the one kept, matching how a real
    de-duplication AUTO-FIX would decide what to drop."""
    seen: set[tuple[Any, ...]] = set()
    failed: list[int] = []
    for i, row in enumerate(records):
        key = tuple(row.get(col) for col in columns)
        if key in seen:
            failed.append(i)
        else:
            seen.add(key)
    return _fail(len(records), failed)


def check_type(records: list[dict[str, Any]], *, column: str, expected_type: str) -> CheckResult:
    converters: dict[str, Callable[[Any], Any]] = {
        "integer": int,
        "float": float,
        "boolean": lambda v: (
            v if isinstance(v, bool) else {"true": True, "false": False}[str(v).lower()]
        ),
    }
    if expected_type == "string":
        return _fail(len(records), [])  # everything from a connector is already str-or-None

    convert = converters.get(expected_type)
    if convert is None:
        raise QualityCheckError(f"unsupported expected_type '{expected_type}'")

    failed = []
    for i, row in enumerate(records):
        value = row.get(column)
        if value in (None, ""):
            continue  # null-ness is check_null's job, not this check's
        try:
            convert(value)
        except (ValueError, KeyError, TypeError):
            failed.append(i)
    return _fail(len(records), failed)


def check_uniqueness(records: list[dict[str, Any]], *, column: str) -> CheckResult:
    """Alias of `check_duplicate` for a single column — kept as a distinct
    named check because the phase spec lists 'duplicate' and 'uniqueness'
    separately, and a caller configuring a single-column primary-key
    uniqueness rule should not have to know they are the same algorithm."""
    return check_duplicate(records, columns=[column])


def check_range(
    records: list[dict[str, Any]],
    *,
    column: str,
    minimum: float | None = None,
    maximum: float | None = None,
) -> CheckResult:
    failed = []
    for i, row in enumerate(records):
        value = row.get(column)
        if value in (None, ""):
            continue
        try:
            number = float(value)  # type: ignore[arg-type]  # guarded by the None/"" check above
        except (TypeError, ValueError):
            failed.append(i)
            continue
        if (minimum is not None and number < minimum) or (maximum is not None and number > maximum):
            failed.append(i)
    return _fail(len(records), failed)


def check_regex(records: list[dict[str, Any]], *, column: str, pattern: str) -> CheckResult:
    try:
        compiled = re.compile(pattern)
    except re.error as exc:
        raise QualityCheckError(f"invalid regex pattern: {exc}") from exc

    failed = [
        i
        for i, row in enumerate(records)
        if row.get(column) not in (None, "") and not compiled.fullmatch(str(row.get(column)))
    ]
    return _fail(len(records), failed)


def check_freshness(
    records: list[dict[str, Any]],
    *,
    column: str,
    max_age_seconds: float,
    now: datetime | None = None,
) -> CheckResult:
    reference = now or datetime.now(UTC)
    failed = []
    for i, row in enumerate(records):
        raw = row.get(column)
        if raw in (None, ""):
            failed.append(i)
            continue
        try:
            timestamp = raw if isinstance(raw, datetime) else datetime.fromisoformat(str(raw))
            if timestamp.tzinfo is None:
                timestamp = timestamp.replace(tzinfo=UTC)
        except ValueError:
            failed.append(i)
            continue
        if (reference - timestamp).total_seconds() > max_age_seconds:
            failed.append(i)
    return _fail(len(records), failed)


def check_referential_integrity(
    records: list[dict[str, Any]], *, column: str, valid_values: set[Any]
) -> CheckResult:
    """`valid_values` is provided by the caller (e.g. the primary-key set of
    a related dataset already loaded) rather than this function reaching
    out to fetch it — keeps the check pure and testable, and matches the
    same "caller supplies context, function stays a pure transform" shape
    as every other check here."""
    failed = [i for i, row in enumerate(records) if row.get(column) not in valid_values]
    return _fail(len(records), failed)


def check_custom_sql(
    records: list[dict[str, Any]], *, sql: str, table_name: str = "batch"
) -> CheckResult:
    """`sql` must be a SELECT that returns one row per failing record, with
    a `row_index` column identifying which one. Runs entirely inside an
    ephemeral, in-memory DuckDB connection scoped to this one call — nothing
    persists after it returns, and the batch is the only data available to
    query (see the module docstring re: global_rule 7).

    The batch is handed to DuckDB as a `pyarrow.Table` via `.register()`
    rather than a raw `list[dict]`: DuckDB's replacement-scan mechanism only
    recognises pandas/Arrow/NumPy objects for querying a Python value
    directly, not plain Python collections.
    """
    if not records:
        # An empty batch has no columns to infer an Arrow schema from —
        # DuckDB rejects a zero-column table outright. Nothing to check.
        return _fail(0, [])

    from apps.databelt_api.sandbox import SandboxError, run_duckdb_select

    indexed = pa.Table.from_pylist([{"row_index": i, **row} for i, row in enumerate(records)])
    # Sandboxed (F2): no file/network access, one SELECT, bounded.
    try:
        column_names, result = run_duckdb_select(sql, {table_name: indexed})
    except SandboxError as exc:
        raise QualityCheckError(f"invalid custom SQL check: {exc}") from exc

    if "row_index" not in column_names:
        raise QualityCheckError("custom SQL check must SELECT a 'row_index' column")
    row_index_position = column_names.index("row_index")
    failed = [row[row_index_position] for row in result]
    return _fail(len(records), failed)


__all__ = [
    "CheckResult",
    "QualityCheckError",
    "check_custom_sql",
    "check_duplicate",
    "check_freshness",
    "check_null",
    "check_range",
    "check_referential_integrity",
    "check_regex",
    "check_type",
    "check_uniqueness",
]
