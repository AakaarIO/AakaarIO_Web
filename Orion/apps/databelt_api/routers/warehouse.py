"""Warehouse — catalog, sandboxed ad-hoc queries, durable query history.

    GET  /api/v1/warehouse/catalog   every relation, joined to the lakehouse table it was published from
    POST /api/v1/warehouse/query     run one read-only statement (sandboxed, SEC-001)
    GET  /api/v1/warehouse/history   this workspace's recent queries (?limit=)

DDL/loading happens through publishing a gold table or a pipeline
WAREHOUSE_LOAD node, never through this surface. Queries run on a read-only
connection (`open_warehouse(read_only=True)`) in a worker thread, so a slow
query can't stall the API's event loop.
"""

from __future__ import annotations

import time
import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from apps.databelt_api.models.data_platform import LakehouseTable, WarehouseQuery
from apps.databelt_api.schemas.warehouse import WarehouseQueryRequest, WarehouseQueryResponse
from apps.databelt_api.warehouse.base import QueryResult, WarehouseError
from apps.databelt_api.warehouse.factory import open_warehouse
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/warehouse", tags=["warehouse"])

QUERY_TIMEOUT_S = 30.0
MAX_ROWS = 1000
MAX_SQL = 20_000
Read = Annotated[Principal, Depends(require_permission("warehouse", "read"))]
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]


def _run(workspace_id: uuid.UUID, sql: str) -> QueryResult:
    # user SQL is sandboxed (SEC-001): one read-only statement on a read-only
    # connection, no file/network/other-database access, bounded time and rows
    with open_warehouse(workspace_id, read_only=True) as wh:
        return wh.execute_user_query(sql, timeout_s=QUERY_TIMEOUT_S, max_rows=MAX_ROWS)


def _catalog(workspace_id: uuid.UUID) -> list[dict[str, Any]]:
    with open_warehouse(workspace_id, read_only=True) as wh:
        return wh.list_relations()


def _json(v: Any) -> Any:
    if v is None or isinstance(v, (str, int, float, bool)):
        return v
    return v.isoformat() if hasattr(v, "isoformat") else str(v)


@router.post("/query", response_model=WarehouseQueryResponse)
async def run_query(payload: WarehouseQueryRequest, db: Db, principal: Read) -> Any:
    sql = payload.sql.strip()
    if not sql or len(sql) > MAX_SQL:
        return JSONResponse(status_code=status.HTTP_400_BAD_REQUEST, content={"detail": f"A query must be 1–{MAX_SQL} characters"})
    started = time.monotonic()
    entry = WarehouseQuery(workspace_id=principal.workspace_id, created_by=principal.user_id, sql=sql, status="failed")
    db.add(entry)
    try:
        result = await run_in_threadpool(_run, principal.workspace_id, sql)
    except WarehouseError as exc:
        entry.error, entry.duration_ms = str(exc)[:2000], int((time.monotonic() - started) * 1000)
        # a response, not an exception, so the failed query stays in history
        return JSONResponse(status_code=status.HTTP_400_BAD_REQUEST, content={"detail": str(exc)})
    entry.status, entry.row_count, entry.truncated = "succeeded", result.row_count, result.truncated
    entry.duration_ms = int((time.monotonic() - started) * 1000)
    return WarehouseQueryResponse(columns=result.columns, rows=[[_json(v) for v in row] for row in result.rows],
                                  row_count=result.row_count, truncated=result.truncated)


@router.get("/catalog")
async def catalog(db: Db, principal: Read) -> dict[str, Any]:
    try:
        relations = await run_in_threadpool(_catalog, principal.workspace_id)
    except WarehouseError as exc:
        return {"relations": [], "error": str(exc)}
    published = {t.warehouse_relation: t for t in (await db.execute(select(LakehouseTable).where(
        LakehouseTable.workspace_id == principal.workspace_id, LakehouseTable.warehouse_relation.is_not(None)))).scalars().all()}
    out = []
    for r in relations:
        fqn = f"{r['database']}.{r['schema']}.{r['name']}"
        src = published.get(fqn)
        out.append({**r, "fqn": fqn, "source_table": None if src is None else {
            "id": str(src.id), "fqn": f"{src.namespace}.{src.name}", "layer": src.layer, "table_version": src.table_version,
            "published_at": src.published_at.isoformat() if src.published_at else None}})
    return {"relations": out}


@router.get("/history")
async def history(db: Db, principal: Read, limit: Annotated[int, Query(ge=1, le=200)] = 50) -> list[dict[str, Any]]:
    rows = (await db.execute(select(WarehouseQuery).where(WarehouseQuery.workspace_id == principal.workspace_id)
                             .order_by(WarehouseQuery.created_at.desc()).limit(limit))).scalars().all()
    return [{"id": str(q.id), "sql": q.sql, "status": q.status, "row_count": q.row_count, "truncated": q.truncated,
             "duration_ms": q.duration_ms, "error": q.error, "created_at": q.created_at.isoformat() if q.created_at else None}
            for q in rows]


__all__ = ["router"]
