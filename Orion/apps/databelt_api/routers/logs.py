"""The structured log query API — filterable by Run, Level, and Date
range, per the acceptance criterion (Pipeline/Node are stored per entry
but not yet exposed as separate filters here; both are recoverable via
`context`/`run_id` today — see PHASE_SUMMARY.md's TODOs)."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.schemas.log_entry import LogEntryRead
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.models.log_entry import LogLevel
from shared.db.session import get_session
from shared.logs.service import LogService

router = APIRouter(prefix="/api/v1/logs", tags=["logs"])


@router.get("", response_model=list[LogEntryRead])
async def query_logs(
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("logs", "read"))],
    run_id: UUID | None = None,
    level: LogLevel | None = None,
    since: datetime | None = None,
    until: datetime | None = None,
    limit: Annotated[int, Query(ge=1, le=1000)] = 200,
) -> list[LogEntryRead]:
    rows = await LogService(session, principal.workspace_id).query(
        run_id=run_id, level=level, since=since, until=until, limit=limit
    )
    return [LogEntryRead.model_validate(row) for row in rows]


__all__ = ["router"]
