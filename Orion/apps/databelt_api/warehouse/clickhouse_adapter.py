"""Production Warehouse adapter over a live ClickHouse server, via the
official `clickhouse-connect` HTTP client.

ClickHouse itself has only a two-level Database -> Table hierarchy (no
separate "schema" level between them) — this adapter maps our three-level
interface onto that by folding `schema` into the table name as
`{schema}__{table}`, a documented, deliberate flattening rather than a
silent mismatch (the same kind of explicit mapping decision
`schema_registry.diff`'s breaking-change classification documents).

`clickhouse_connect` is imported lazily inside `__init__`, not at module
level: a process that never talks to a real warehouse (every unit test,
every process besides the pipeline worker) has no reason to import it, and
every call here needs a reachable ClickHouse server — unverified in this
environment for the same reason Postgres integration tests are, throughout
this project.
"""

from __future__ import annotations

import time
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any

from apps.databelt_api.warehouse.base import (
    ColumnDef,
    QueryHistoryEntry,
    QueryResult,
    WarehouseAdapter,
    WarehouseError,
)

if TYPE_CHECKING:
    from clickhouse_connect.driver.client import Client

_CLICKHOUSE_TYPES = {
    "string": "String",
    "integer": "Int64",
    "float": "Float64",
    "boolean": "Bool",
    "datetime": "DateTime64(3)",
}


class ClickHouseAdapter(WarehouseAdapter):
    def __init__(
        self,
        *,
        host: str,
        port: int = 8123,
        username: str = "default",
        password: str = "",
        secure: bool = False,
    ) -> None:
        import clickhouse_connect

        self._client: Client = clickhouse_connect.get_client(
            host=host, port=port, username=username, password=password, secure=secure
        )
        self._history: list[QueryHistoryEntry] = []

    def create_database(self, database: str) -> None:
        self._client.command(f"CREATE DATABASE IF NOT EXISTS {_quote_ident(database)}")

    def create_schema(self, database: str, schema: str) -> None:
        # No-op: see module docstring — `schema` folds into the table name
        # at create_table/create_view/load_records/query time instead of
        # requiring its own ClickHouse-side object.
        del database, schema

    def create_table(
        self, database: str, schema: str, table: str, columns: list[ColumnDef]
    ) -> None:
        if not columns:
            raise WarehouseError("create_table requires at least one column")
        column_sql = ", ".join(
            f"{_quote_ident(c.name)} {_CLICKHOUSE_TYPES.get(c.data_type, 'String')}"
            for c in columns
        )
        qualified = _qualify(database, schema, table)
        order_by = _quote_ident(columns[0].name)
        self._client.command(
            f"CREATE TABLE IF NOT EXISTS {qualified} ({column_sql}) "
            f"ENGINE = MergeTree ORDER BY {order_by}"
        )

    def create_view(self, database: str, schema: str, view: str, query: str) -> None:
        qualified = _qualify(database, schema, view)
        self._client.command(f"CREATE OR REPLACE VIEW {qualified} AS {query}")

    def load_records(
        self, database: str, schema: str, table: str, records: list[dict[str, Any]]
    ) -> int:
        if not records:
            return 0
        qualified = _qualify(database, schema, table)
        columns = list(records[0].keys())
        rows = [[record.get(c) for c in columns] for record in records]
        self._client.insert(qualified, rows, column_names=columns)
        return len(records)

    def literal(self, value: Any) -> str:
        """ClickHouse treats backslash as an escape inside '...', so it is
        escaped too — otherwise a value ending in \\ could close the string."""
        from apps.databelt_api.semantic.compiler import standard_literal

        if isinstance(value, str):
            return "'" + value.replace("\\", "\\\\").replace("'", "\\'") + "'"
        return standard_literal(value)

    def execute_user_query(self, sql: str, *, timeout_s: float, max_rows: int) -> QueryResult:
        """User SQL on ClickHouse runs with the server's own guards: readonly=1
        (no writes, no settings changes), a time limit and a result cap.
        Workspace isolation on a shared ClickHouse still needs a per-workspace
        database user (see PLATFORM.md) — not verifiable without a server here."""
        started = time.monotonic()
        try:
            result = self._client.query(sql, settings={
                "readonly": 1, "max_execution_time": max(1, int(timeout_s)),
                "max_result_rows": max_rows + 1, "result_overflow_mode": "break",
            })
            rows = [tuple(row) for row in result.result_rows]
        except Exception as exc:
            self._history.append(QueryHistoryEntry(sql=sql, ok=False, row_count=0, duration_ms=(time.monotonic() - started) * 1000,
                                                   executed_at=datetime.now(UTC), error=str(exc)))
            raise WarehouseError(f"query failed: {exc}") from exc
        out = QueryResult(columns=list(result.column_names), rows=rows[:max_rows], truncated=len(rows) > max_rows)
        self._history.append(QueryHistoryEntry(sql=sql, ok=True, row_count=out.row_count, duration_ms=(time.monotonic() - started) * 1000,
                                               executed_at=datetime.now(UTC)))
        return out

    def execute_query(self, sql: str) -> QueryResult:
        started = time.monotonic()
        try:
            result = self._client.query(sql)
            query_result = QueryResult(
                columns=list(result.column_names),
                rows=[tuple(row) for row in result.result_rows],
            )
        except Exception as exc:
            self._history.append(
                QueryHistoryEntry(
                    sql=sql,
                    ok=False,
                    row_count=0,
                    duration_ms=(time.monotonic() - started) * 1000,
                    executed_at=datetime.now(UTC),
                    error=str(exc),
                )
            )
            raise WarehouseError(f"query failed: {exc}") from exc

        self._history.append(
            QueryHistoryEntry(
                sql=sql,
                ok=True,
                row_count=query_result.row_count,
                duration_ms=(time.monotonic() - started) * 1000,
                executed_at=datetime.now(UTC),
            )
        )
        return query_result

    def query_history(self) -> list[QueryHistoryEntry]:
        return list(self._history)


def _quote_ident(identifier: str) -> str:
    if not identifier.replace("_", "").isalnum():
        raise WarehouseError(f"invalid identifier: {identifier!r}")
    return f"`{identifier}`"


def _qualify(database: str, schema: str, name: str) -> str:
    folded = f"{schema}__{name}"
    return f"{_quote_ident(database)}.{_quote_ident(folded)}"


__all__ = ["ClickHouseAdapter"]
