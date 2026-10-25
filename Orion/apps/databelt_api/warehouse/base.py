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
