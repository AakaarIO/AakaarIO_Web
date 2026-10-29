"""Running tenant-authored SQL safely (security review F2).

Every engine that executes SQL a workspace member wrote — the SQL and Polars
transform engines and custom-SQL quality checks — goes through here:

- `run_duckdb_select`: an in-memory DuckDB connection holding only the tables
  passed in, with `enable_external_access=false` then `lock_configuration=true`
  (no read_csv / read_text / COPY / ATTACH / httpfs, and the query can't turn
  them back on), exactly one SELECT statement, a timeout and a row cap. The
  same lockdown `warehouse.duckdb_adapter.execute_user_query` uses.
- `check_select_only`: for engines without such a switch (Polars SQL has
  read_csv/read_parquet/... table functions), parse the query with DuckDB's
  parser and allow only tables that were passed in or defined by the query's
  own CTEs, and no table functions at all. Unparseable SQL is refused.
"""

from __future__ import annotations

import json
import threading
from typing import Any

import duckdb
import pyarrow as pa

DEFAULT_TIMEOUT_S = 30.0
DEFAULT_MAX_ROWS = 1_000_000


class SandboxError(Exception):
    """The SQL was refused, failed, or ran out of time/rows."""


def _locked_connection() -> duckdb.DuckDBPyConnection:
    con = duckdb.connect(database=":memory:")
    con.execute("SET enable_external_access = false")
    con.execute("SET lock_configuration = true")
    return con


def _one_select(con: duckdb.DuckDBPyConnection, sql: str) -> None:
    try:
        statements = duckdb.extract_statements(sql)
    except duckdb.Error as exc:
        raise SandboxError(f"invalid SQL: {exc}") from exc
    if len(statements) != 1:
        raise SandboxError("write exactly one SELECT statement")
    if statements[0].type != duckdb.StatementType.SELECT:
        raise SandboxError("only a SELECT query is allowed here")


def run_duckdb_select(sql: str, tables: dict[str, pa.Table], *, timeout_s: float = DEFAULT_TIMEOUT_S,
                      max_rows: int = DEFAULT_MAX_ROWS) -> tuple[list[str], list[tuple[Any, ...]]]:
    con = _locked_connection()
    try:
        _one_select(con, sql)
        for name, table in tables.items():
            con.register(name, table)
        timer = threading.Timer(timeout_s, con.interrupt)
        timer.start()
        try:
            result = con.execute(sql)
            columns = [d[0] for d in result.description or []]
            rows = result.fetchmany(max_rows + 1)
        except duckdb.InterruptException as exc:
            raise SandboxError(f"query took longer than {timeout_s:g}s") from exc
        except duckdb.Error as exc:
            raise SandboxError(str(exc)) from exc
        finally:
            timer.cancel()
        if len(rows) > max_rows:
            raise SandboxError(f"query returned more than {max_rows} rows")
        return columns, rows
    finally:
        con.close()


def _walk(node: Any, found: dict[str, set[str]]) -> None:
    if isinstance(node, dict):
        kind = node.get("type")
        if kind == "TABLE_FUNCTION":
            found["functions"].add(str((node.get("function") or {}).get("function_name") or "?"))
        elif kind == "BASE_TABLE":
            found["tables"].add(str(node.get("table_name") or "").lower())
            if node.get("schema_name") or node.get("catalog_name"):
                found["qualified"].add(str(node.get("table_name")))
        cte = node.get("cte_map")
        if isinstance(cte, dict):
            for entry in cte.get("map") or []:
                if isinstance(entry, dict) and entry.get("key"):
                    found["ctes"].add(str(entry["key"]).lower())
        for value in node.values():
            _walk(value, found)
    elif isinstance(node, list):
        for value in node:
            _walk(value, found)


def check_select_only(sql: str, allowed_tables: set[str]) -> None:
    """Refuse anything but one SELECT over `allowed_tables` (and its own CTEs)."""
    con = duckdb.connect(database=":memory:")
    try:
        _one_select(con, sql)
        tree = json.loads(con.execute("SELECT json_serialize_sql(?)", [sql]).fetchone()[0])
    except duckdb.Error as exc:
        raise SandboxError(f"invalid SQL: {exc}") from exc
    finally:
        con.close()
    if tree.get("error"):
        raise SandboxError(f"invalid SQL: {tree.get('error_message') or 'could not be parsed'}")
    found: dict[str, set[str]] = {"tables": set(), "functions": set(), "ctes": set(), "qualified": set()}
    _walk(tree, found)
    if found["functions"]:
        raise SandboxError(f"table functions aren't allowed here ({', '.join(sorted(found['functions']))})")
    if found["qualified"]:
        raise SandboxError("only the batch tables can be queried")
    unknown = found["tables"] - {t.lower() for t in allowed_tables} - found["ctes"]
    if unknown:
        raise SandboxError(f"only {', '.join(sorted(allowed_tables))} can be queried, not {', '.join(sorted(unknown))}")


__all__ = ["SandboxError", "check_select_only", "run_duckdb_select"]
