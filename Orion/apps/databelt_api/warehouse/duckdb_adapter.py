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
import threading
import time
import uuid
from datetime import UTC, datetime
from typing import Any

import duckdb
import pyarrow as pa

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
    def __init__(self, *, db_path: str = ":memory:", read_only: bool = False) -> None:
        """`read_only=True` is the user-query sandbox: a private in-memory
        instance that attaches this workspace's files READ_ONLY. Its locked
        configuration then can't leak into the writer instance (DuckDB
        settings are per instance, and a file has one handle per process)."""
        self._db_path = db_path
        self._read_only = read_only and db_path != ":memory:"
        self._history: list[QueryHistoryEntry] = []
        if self._read_only:
            self._connection = duckdb.connect(database=":memory:")
            if os.path.exists(db_path):
                self._connection.execute(f"ATTACH {_literal(db_path)} AS workspace (READ_ONLY)")
                self._connection.execute("USE workspace")
        else:
            if db_path != ":memory:":
                parent = os.path.dirname(db_path)
                if parent:
                    os.makedirs(parent, exist_ok=True)
            self._connection = duckdb.connect(database=db_path)
        self._attach_existing_databases()

    def close(self) -> None:
        """Release the file handles — the next adapter in this process (reader
        or writer) can't open the same files until this one lets go."""
        try:
            self._connection.close()
        except duckdb.Error:
            pass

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
        if self._read_only:
            path = os.path.join(self._databases_dir, f"{database}.duckdb")
            if not os.path.exists(path):
                raise WarehouseError(f"database '{database}' does not exist")
            return _literal(path)
        os.makedirs(self._databases_dir, exist_ok=True)
        path = os.path.join(self._databases_dir, f"{database}.duckdb")
        return _literal(path)

    def create_database(self, database: str) -> None:
        # A DuckDB ATTACH name must be a bare identifier, so only the target
        # is a quoted literal.
        statement = f"ATTACH {self._attach_target(database)} AS {_quote_ident(database)}"
        if self._read_only:
            statement += " (READ_ONLY)"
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
        # One columnar insert through Arrow. Row-by-row executemany took ~8 ms
        # a row (10k rows: 82 s) — far too slow for publishing a table.
        batch = pa.Table.from_pylist([{c: record.get(c) for c in columns} for record in records])
        view = f"_load_{uuid.uuid4().hex[:12]}"
        self._connection.register(view, batch)
        try:
            self._connection.execute(f"INSERT INTO {qualified} ({column_list}) SELECT {column_list} FROM {view}")
        finally:
            self._connection.unregister(view)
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

    # Statement types a user may run: reads only. DuckDB's own parser decides,
    # so comments, casing or a second statement after `;` can't sneak a write in.
    _USER_STATEMENTS = frozenset({duckdb.StatementType.SELECT, duckdb.StatementType.EXPLAIN})

    def execute_user_query(self, sql: str, *, timeout_s: float, max_rows: int) -> QueryResult:
        """Sandboxed execution of user SQL (SEC-001).

        - exactly one SELECT / EXPLAIN statement, as parsed by DuckDB itself
        - `enable_external_access=false`, then `lock_configuration=true`: no
          read_csv/glob/COPY on server files, no ATTACH of another workspace's
          database, and the query can't switch either setting back on
        - interrupted after `timeout_s`; at most `max_rows` rows returned
        """
        try:
            statements = duckdb.extract_statements(sql)
        except duckdb.Error as exc:
            raise WarehouseError(f"query failed: {exc}") from exc
        if len(statements) != 1:
            raise WarehouseError("run one statement at a time")
        if statements[0].type not in self._USER_STATEMENTS:
            raise WarehouseError("only SELECT queries can be run here")

        con = self._connection
        if not getattr(self, "_sandboxed", False):  # once per connection; locked for good after
            con.execute("SET enable_external_access = false")
            con.execute("SET lock_configuration = true")
            self._sandboxed = True
        timer = threading.Timer(timeout_s, con.interrupt)
        started = time.monotonic()
        timer.start()
        try:
            result = con.execute(sql)
            columns = [d[0] for d in result.description or []]
            fetched = result.fetchmany(max_rows + 1)
        except duckdb.InterruptException as exc:
            self._record(sql, started, error=f"timed out after {timeout_s:g}s")
            raise WarehouseError(f"query timed out after {timeout_s:g}s") from exc
        except duckdb.Error as exc:
            self._record(sql, started, error=str(exc))
            raise WarehouseError(f"query failed: {exc}") from exc
        finally:
            timer.cancel()
        truncated = len(fetched) > max_rows
        out = QueryResult(columns=columns, rows=fetched[:max_rows], truncated=truncated)
        self._record(sql, started, rows=out.row_count)
        return out

    def _record(self, sql: str, started: float, *, rows: int = 0, error: str | None = None) -> None:
        self._history.append(QueryHistoryEntry(sql=sql, ok=error is None, row_count=rows,
                                               duration_ms=(time.monotonic() - started) * 1000,
                                               executed_at=datetime.now(UTC), error=error))

    def list_relations(self) -> list[dict[str, Any]]:
        rows = self._connection.execute(
            """SELECT c.table_catalog, c.table_schema, c.table_name, t.table_type, c.column_name, c.data_type
               FROM information_schema.columns c
               JOIN information_schema.tables t
                 ON t.table_catalog = c.table_catalog AND t.table_schema = c.table_schema AND t.table_name = c.table_name
               WHERE c.table_catalog NOT IN ('system', 'temp') AND c.table_schema <> 'information_schema'
               ORDER BY 1, 2, 3, c.ordinal_position"""
        ).fetchall()
        out: dict[tuple[str, str, str], dict[str, Any]] = {}
        for db, schema, name, kind, col, dtype in rows:
            rel = out.setdefault((db, schema, name), {"database": db, "schema": schema, "name": name,
                                                       "kind": "view" if "VIEW" in (kind or "") else "table", "columns": []})
            rel["columns"].append({"name": col, "type": dtype})
        return list(out.values())

    def query_history(self) -> list[QueryHistoryEntry]:
        return list(self._history)


def _literal(path: str) -> str:
    return "'" + path.replace("'", "''") + "'"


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
