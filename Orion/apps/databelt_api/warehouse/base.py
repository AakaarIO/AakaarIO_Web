"""The Warehouse adapter interface: Database -> Schema -> Table -> View,
query execution, and query history — the swappable-adapter shape the
architecture doc specifies, so a pipeline's WAREHOUSE_LOAD node (and any
future ad-hoc query surface) depends on `WarehouseAdapter` alone. Two
implementations exist: `DuckDBWarehouseAdapter` (embedded, genuinely
provable offline — see its own docstring) and `ClickHouseAdapter` (the
production target, needs a live server — same infra-gap status as Postgres
throughout this project).
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any


class WarehouseError(Exception):
    """A DDL/DML statement failed, or a query was malformed."""


@dataclass(frozen=True, slots=True)
class ColumnDef:
    name: str
    data_type: str  # "string" | "integer" | "float" | "boolean" | "datetime"


@dataclass(frozen=True, slots=True)
class QueryResult:
    columns: list[str]
    rows: list[tuple[Any, ...]]
    row_count: int = field(init=False)
    # True when `rows` stopped at the caller's row cap (more rows exist)
    truncated: bool = False

    def __post_init__(self) -> None:
        object.__setattr__(self, "row_count", len(self.rows))

    def to_dicts(self) -> list[dict[str, Any]]:
        return [dict(zip(self.columns, row, strict=True)) for row in self.rows]


@dataclass(frozen=True, slots=True)
class QueryHistoryEntry:
    sql: str
    ok: bool
    row_count: int
    duration_ms: float
    executed_at: datetime
    error: str | None = None


class WarehouseAdapter(ABC):
    """Base for every Warehouse backend."""

    @abstractmethod
    def create_database(self, database: str) -> None: ...

    @abstractmethod
    def create_schema(self, database: str, schema: str) -> None: ...

    @abstractmethod
    def create_table(
        self, database: str, schema: str, table: str, columns: list[ColumnDef]
    ) -> None: ...

    @abstractmethod
    def create_view(self, database: str, schema: str, view: str, query: str) -> None: ...

    @abstractmethod
    def load_records(
        self, database: str, schema: str, table: str, records: list[dict[str, Any]]
    ) -> int:
        """Insert `records` into an existing table. Returns the row count
        inserted."""

    @abstractmethod
    def execute_query(self, sql: str) -> QueryResult:
        """Run an arbitrary read query, recording it in `query_history()`
        regardless of success or failure."""

    @abstractmethod
    def execute_user_query(self, sql: str, *, timeout_s: float, max_rows: int) -> QueryResult:
        """Run SQL a *user* typed. Unlike `execute_query` (internal, trusted
        callers such as WAREHOUSE_LOAD), this must be sandboxed by the engine:
        a single read-only statement, no access to files/network/other
        databases, bounded time and bounded result size."""

    def literal(self, value: Any) -> str:
        """A value as a SQL literal in this engine's dialect."""
        from apps.databelt_api.semantic.compiler import standard_literal

        return standard_literal(value)

    def list_relations(self) -> list[dict[str, Any]]:
        """Every user table/view: database, schema, name, kind, columns.
        Optional — an adapter that can't enumerate its catalog says so."""
        raise WarehouseError("this warehouse backend can't list its catalog")

    @abstractmethod
    def query_history(self) -> list[QueryHistoryEntry]:
        """Every query run through `execute_query` on this adapter
        instance, most recent last."""


__all__ = [
    "ColumnDef",
    "QueryHistoryEntry",
    "QueryResult",
    "WarehouseAdapter",
    "WarehouseError",
]
