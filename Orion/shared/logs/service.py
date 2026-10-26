"""`LogService` — the one write path into the structured log store, and
the one read path out of it (see `shared.db.models.log_entry`'s module
docstring for why this narrow surface is what makes a future Loki swap
contained to two classes)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from shared.db.models.log_entry import LogEntry, LogLevel
from shared.logs.repository import LogRepository


class LogService:
    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._session = session
        self._workspace_id = workspace_id
        self._repo = LogRepository(session, workspace_id)

    async def write(
        self,
        *,
        level: LogLevel,
        message: str,
        source: str,
        run_id: uuid.UUID | None = None,
        pipeline_id: uuid.UUID | None = None,
        node_id: uuid.UUID | None = None,
        context: dict[str, Any] | None = None,
    ) -> LogEntry:
        return await self._repo.create(
            level=level,
            message=message,
            source=source,
            run_id=run_id,
            pipeline_id=pipeline_id,
            node_id=node_id,
            context=context or {},
        )

    async def query(
        self,
        *,
        run_id: uuid.UUID | None = None,
        level: LogLevel | None = None,
        since: datetime | None = None,
        until: datetime | None = None,
        limit: int = 200,
    ) -> list[LogEntry]:
        return await self._repo.query(
            run_id=run_id, level=level, since=since, until=until, limit=limit
        )


__all__ = ["LogService"]
