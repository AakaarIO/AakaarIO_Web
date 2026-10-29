"""`CdcProducerService` — polls a source table, diffs against the last
checkpointed snapshot (`apps.databelt_api.cdc.diff.capture_changes`), and
publishes each change to the `cdc.{table_name}` topic on the shared
`StreamBroker`.

This is poll-based CDC (see `apps.databelt_api.cdc.diff`'s module
docstring for why, not WAL-based CDC) — a real, working strategy, wired
here to a real Postgres table via a validated, dynamically-named `SELECT *`
(the table name is operator-configured, never end-user input, the same
trust boundary `semantic.compiler` applies to a `MetricDefinition`'s table
name).
"""

from __future__ import annotations

import re
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.cdc.diff import capture_changes
from apps.databelt_api.repositories.cdc_checkpoint import CdcCheckpointRepository
from shared.streaming.broker import StreamBroker

_IDENTIFIER = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*\Z")


class CdcError(Exception):
    """An invalid table/key-column name was supplied."""


def _validate_identifier(value: str) -> str:
    if not _IDENTIFIER.match(value):
        raise CdcError(f"invalid identifier: {value!r}")
    return value


def cdc_schema(workspace_id: uuid.UUID) -> str:
    """The only schema CDC reads for a workspace. The table name reaches this
    service from any streaming:write user, so CDC must never resolve it
    against the platform's own tables (users, api_keys, other tenants' CRM
    rows — SEC-007); an operator loads/replicates source tables here."""
    return f"cdc_ws_{workspace_id.hex}"


def cdc_topic(workspace_id: uuid.UUID, table_name: str) -> str:
    """Per-workspace topic: `cdc.<table>` was shared by every workspace that
    had a table of that name (SEC-006)."""
    return f"cdc.{workspace_id.hex}.{_validate_identifier(table_name)}"


class CdcProducerService:
    def __init__(
        self, session: AsyncSession, workspace_id: uuid.UUID, *, broker: StreamBroker
    ) -> None:
        self._session = session
        self._workspace_id = workspace_id
        self._checkpoints = CdcCheckpointRepository(session, workspace_id)
        self._broker = broker

    async def poll(self, table_name: str, *, key_column: str) -> int:
        """Reads the current full state of `table_name`, diffs it against
        the last checkpoint, publishes every change, and stores the new
        snapshot. Returns the number of change events published."""
        table = _validate_identifier(table_name)
        key = _validate_identifier(key_column)
        schema = cdc_schema(self._workspace_id)
        exists = (await self._session.execute(
            text("SELECT 1 FROM information_schema.tables WHERE table_schema = :s AND table_name = :t"),
            {"s": schema, "t": table},
        )).first()
        if exists is None:
            raise CdcError(f"no table '{table}' in this workspace's CDC schema ({schema})")

        rows = (await self._session.execute(text(f'SELECT * FROM "{schema}"."{table}"'))).mappings().all()
        current = {str(row[key]): dict(row) for row in rows}

        checkpoint = await self._checkpoints.get_by_table(table_name)
        previous: dict[str, dict[str, Any]] = checkpoint.last_snapshot if checkpoint else {}

        events = capture_changes(previous, current, table=table_name)
        topic = cdc_topic(self._workspace_id, table_name)
        for event in events:
            self._broker.publish(
                topic,
                key=event.key,
                payload={
                    "op": event.op,
                    "table": event.table,
                    "key": event.key,
                    "before": event.before,
                    "after": event.after,
                },
            )

        if checkpoint is None:
            await self._checkpoints.create(
                table_name=table_name,
                key_column=key_column,
                last_snapshot=current,
                last_polled_at=datetime.now(UTC),
            )
        else:
            await self._checkpoints.update(
                checkpoint.id, last_snapshot=current, last_polled_at=datetime.now(UTC)
            )

        return len(events)


__all__ = ["CdcError", "CdcProducerService"]
