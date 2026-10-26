"""Embedded, in-process Warehouse adapter over DuckDB's own multi-database
`ATTACH` support — genuinely implements the full Database -> Schema ->
Table -> View hierarchy the interface specifies, with no server of its own,
so the Phase 6 acceptance criterion ("the resulting table is query-able via
the Warehouse adapter with correct row counts and types") is provable
directly, offline, the same "prove the real behaviour without infra"
discipline the rest of this project follows.

Used as the local/dev/test Warehouse; `ClickHouseAdapter` is the production
target for a real multi-tenant analytical cluster.
"""

from __future__ import annotations

import os
import time
import uuid
from datetime import UTC, datetime
from typing import Any

import duckdb

from apps.databelt_api.warehouse.base import (
    ColumnDef,
    QueryHistoryEntry,
    QueryResult,
    WarehouseAdapter,
    WarehouseError,
)

_DUCKDB_TYPES = {
    "string": "VARCHAR",
    "integer": "BIGINT",
    "float": "DOUBLE",
    "boolean": "BOOLEAN",
    "datetime": "TIMESTAMP",
}


class DuckDBWarehouseAdapter(WarehouseAdapter):
    def __init__(self, *, db_path: str = ":memory:") -> None:
        if db_path != ":memory:":
            parent = os.path.dirname(db_path)
            if parent:
                os.makedirs(parent, exist_ok=True)
        self._db_path = db_path
        self._connection = duckdb.connect(database=db_path)
        self._history: list[QueryHistoryEntry] = []
        self._attach_existing_databases()

    @property
    def _databases_dir(self) -> str:
        """Where this adapter's named databases live: a directory of its own,
        beside the main file and named after it. Keeping them under one
        adapter-specific directory is what stops one workspace's warehouse
        from attaching another's files (global_rule 2)."""
        return self._db_path.removesuffix(".duckdb")

    def _attach_existing_databases(self) -> None:
        """Re-attach every database this adapter already has on disk.

        An ATTACH lives in a single DuckDB connection, so a query arriving on
        a fresh adapter — the API process answering `/warehouse/query` after a
        worker did the load — would otherwise report "Catalog does not exist"
        for a database sitting right there on disk.
        """
        if self._db_path == ":memory:":
            return
        directory = self._databases_dir
        if not os.path.isdir(directory):
            return
        for entry in sorted(os.listdir(directory)):
            if entry.endswith(".duckdb"):
                self.create_database(entry[: -len(".duckdb")])

    def _attach_target(self, database: str) -> str:
        """Where a named database lives.

        An in-memory adapter (the tests, and any purely transient use) gets an
        in-memory catalog. A file-backed one gets a file of its own next to
        the main database — otherwise a table loaded by a Celery worker would
        exist only inside that worker process and be gone by the time anyone
        queried for it, which is exactly the "loaded 5 rows, warehouse is
        empty" result this used to produce.
        """
        if self._db_path == ":memory:":
            return "':memory:'"
        os.makedirs(self._databases_dir, exist_ok=True)
        path = os.path.join(self._databases_dir, f"{database}.duckdb")
        return "'" + path.replace("'", "''") + "'"

    def create_database(self, database: str) -> None:
        # A DuckDB ATTACH name must be a bare identifier, so only the target
        # is a quoted literal.
        statement = f"ATTACH {self._attach_target(database)} AS {_quote_ident(database)}"
        try:
            self._connection.execute(statement)
        except duckdb.Error as exc:
            # Already attached in this connection — creating a database that
            # exists is a no-op, not an error, for every other adapter.
            if "already" not in str(exc).lower():
                raise WarehouseError(f"could not create database '{database}': {exc}") from exc

    def create_schema(self, database: str, schema: str) -> None:
        self._connection.execute(
            f"CREATE SCHEMA IF NOT EXISTS {_quote_ident(database)}.{_quote_ident(schema)}"
        )

    def create_table(
        self, database: str, schema: str, table: str, columns: list[ColumnDef]
    ) -> None:
        if not columns:
            raise WarehouseError("create_table requires at least one column")
        column_sql = ", ".join(
            f"{_quote_ident(c.name)} {_DUCKDB_TYPES.get(c.data_type, 'VARCHAR')}" for c in columns
        )
        qualified = _qualify(database, schema, table)
        self._connection.execute(f"CREATE OR REPLACE TABLE {qualified} ({column_sql})")

    def create_view(self, database: str, schema: str, view: str, query: str) -> None:
        qualified = _qualify(database, schema, view)
        self._connection.execute(f"CREATE OR REPLACE VIEW {qualified} AS {query}")

    def load_records(
        self, database: str, schema: str, table: str, records: list[dict[str, Any]]
    ) -> int:
        if not records:
            return 0
        qualified = _qualify(database, schema, table)
        columns = list(records[0].keys())
        column_list = ", ".join(_quote_ident(c) for c in columns)
        placeholders = ", ".join("?" for _ in columns)
        rows = [[record.get(c) for c in columns] for record in records]
        self._connection.executemany(
            f"INSERT INTO {qualified} ({column_list}) VALUES ({placeholders})", rows
        )
        return len(records)

    def execute_query(self, sql: str) -> QueryResult:
        started = time.monotonic()
        try:
            result = self._connection.execute(sql)
            rows = result.fetchall()
            columns = [d[0] for d in result.description or []]
            query_result = QueryResult(columns=columns, rows=rows)
        except duckdb.Error as exc:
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
    return f'"{identifier}"'


def _qualify(database: str, schema: str, name: str) -> str:
    return f"{_quote_ident(database)}.{_quote_ident(schema)}.{_quote_ident(name)}"


def scratch_database_name() -> str:
    """A collision-free database name for adapters that attach a fresh
    catalog per call rather than reusing a fixed one."""
    return f"db_{uuid.uuid4().hex[:12]}"


__all__ = ["DuckDBWarehouseAdapter", "scratch_database_name"]
