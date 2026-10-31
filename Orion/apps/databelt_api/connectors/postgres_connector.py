"""PostgreSQL source connector — one instance reads one table.

Streaming uses a psycopg named (server-side) cursor: rows are fetched from
the server in `itersize`-sized batches rather than the whole result set
landing client-side at once, so bounded memory (global_rule 8) holds at the
driver level, not just in this class's own buffering.

global_rule 6: every failure path scrubs the password out of whatever the
driver's exception message contains before it becomes a `ConnectionTestResult`
or a raised `ConnectorError` — see `tests/unit/test_connector_redaction.py`.
"""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import psycopg
from psycopg import sql

from apps.databelt_api.connectors.base import (
    ColumnSchema,
    ConnectionTestResult,
    Connector,
    ConnectorError,
    RecordBatch,
)
from shared.security.vault import scrub_secret_values

_PG_TYPE_TO_LOGICAL: dict[str, str] = {
    "integer": "integer",
    "bigint": "integer",
    "smallint": "integer",
    "numeric": "float",
    "real": "float",
    "double precision": "float",
    "boolean": "boolean",
    "timestamp without time zone": "datetime",
    "timestamp with time zone": "datetime",
    "date": "datetime",
}


def _map_type(pg_type: str) -> str:
    return _PG_TYPE_TO_LOGICAL.get(pg_type, "string")


class PostgresConnector(Connector):
    def __init__(
        self,
        *,
        host: str,
        port: int,
        database: str,
        user: str,
        password: str,
        table: str,
        sslmode: str = "prefer",
        connect_timeout: int = 5,
    ) -> None:
        self._host = host
        self._port = port
        self._database = database
        self._user = user
        self._password = password
        self._table = table
        self._sslmode = sslmode
        self._connect_timeout = connect_timeout

    def _secrets(self) -> list[str]:
        return [self._password]

    def _connect(self) -> psycopg.Connection[tuple[Any, ...]]:
        # Security review F4: the host is a tenant's choice — it must be a public
        # address, and libpq connects to the address checked (hostaddr), so DNS
        # can't be re-pointed in between; `host` still names the server for TLS.
        from shared.net.egress import EgressError, check_host

        try:
            address = check_host(self._host, self._port)
        except EgressError as exc:
            raise ConnectorError(str(exc)) from exc
        return psycopg.connect(
            host=self._host,
            hostaddr=address,
            port=self._port,
            dbname=self._database,
            user=self._user,
            password=self._password,
            sslmode=self._sslmode,
            connect_timeout=self._connect_timeout,
        )

    def test_connection(self) -> ConnectionTestResult:
        try:
            with self._connect() as conn, conn.cursor() as cur:
                cur.execute("SELECT 1")
        except Exception as exc:
            return ConnectionTestResult(
                ok=False, message=scrub_secret_values(str(exc), self._secrets())
            )
        return ConnectionTestResult(ok=True, message="Connected successfully")

    def discover_schema(self) -> list[ColumnSchema]:
        query = """
            SELECT column_name, data_type, is_nullable
            FROM information_schema.columns
            WHERE table_name = %s
            ORDER BY ordinal_position
        """
        try:
            with self._connect() as conn, conn.cursor() as cur:
                cur.execute(query, (self._table,))
                rows = cur.fetchall()
        except Exception as exc:
            raise ConnectorError(scrub_secret_values(str(exc), self._secrets())) from exc

        if not rows:
            raise ConnectorError(f"table '{self._table}' not found or has no columns")
        return [
            ColumnSchema(name=name, data_type=_map_type(data_type), nullable=(is_nullable == "YES"))
            for name, data_type, is_nullable in rows
        ]

    def read_chunks(self, *, chunk_size: int, start_batch: int = 0) -> Iterator[RecordBatch]:
        if chunk_size < 1:
            raise ValueError("chunk_size must be at least 1")

        query = sql.SQL("SELECT * FROM {}").format(sql.Identifier(self._table))
        try:
            with self._connect() as conn, conn.cursor(name="orion_ingestion_cursor") as cur:
                cur.itersize = chunk_size
                cur.execute(query)
                column_names = [column.name for column in cur.description or []]

                batch: list[dict[str, Any]] = []
                batch_index = 0
                for row in cur:
                    batch.append(dict(zip(column_names, row, strict=True)))
                    if len(batch) >= chunk_size:
                        if batch_index >= start_batch:
                            yield RecordBatch(records=list(batch), batch_index=batch_index)
                        batch = []
                        batch_index += 1

                if batch and batch_index >= start_batch:
                    yield RecordBatch(records=batch, batch_index=batch_index)
        except psycopg.Error as exc:
            raise ConnectorError(scrub_secret_values(str(exc), self._secrets())) from exc


__all__ = ["PostgresConnector"]
