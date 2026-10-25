"""LogEntry repository — `query`'s `WHERE` construction mirrors
`shared.logs.filter.matches` exactly (see that module's docstring)."""

from __future__ import annotations

import uuid
from datetime import datetime

from shared.db.models.log_entry import LogEntry, LogLevel
from shared.db.repository import WorkspaceScopedRepository


class LogRepository(WorkspaceScopedRepository[LogEntry]):
    model = LogEntry

    async def query(
        self,
        *,
        run_id: uuid.UUID | None = None,
        level: LogLevel | None = None,
        since: datetime | None = None,
        until: datetime | None = None,
        limit: int = 200,
    ) -> list[LogEntry]:
        stmt = self.scoped_select()
        if run_id is not None:
            stmt = stmt.where(LogEntry.run_id == run_id)
        if level is not None:
            stmt = stmt.where(LogEntry.level == level)
        if since is not None:
            stmt = stmt.where(LogEntry.created_at >= since)
        if until is not None:
            stmt = stmt.where(LogEntry.created_at <= until)
        stmt = stmt.order_by(LogEntry.created_at.desc()).limit(limit)
        result = await self._session.execute(stmt)
        return list(result.scalars().all())


__all__ = ["LogRepository"]
