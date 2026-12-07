"""Storage & Optimize — footprint of the workspace's lakehouse and warehouse,
and the maintenance jobs that keep it efficient.

    GET  /api/v1/storage/overview                 totals, per layer, growth, quota (if the plan has one)
    GET  /api/v1/storage/tables                   inventory (?layer= ?q= ?sort= ?limit= ?offset=)
    GET  /api/v1/storage/tables/{id}              one table: footprint, owner, dependencies, history, jobs
    POST /api/v1/storage/tables/{id}/compact      merge small files (row count verified)
    POST /api/v1/storage/tables/{id}/vacuum       delete unreferenced files ≥ 7 days old (dry run, then confirm)
    POST /api/v1/storage/tables/{id}/retention    delete rows older than a cutoff (dry run, then confirm)
    GET  /api/v1/storage/jobs                     job history (runs)

Every number is measured from the Delta log or the filesystem when asked;
nothing is cached or estimated unless it says so. Destructive actions take
a dry run first and need the table's name typed back (`confirm`). Each run
is a durable Run with an audit entry.
"""

from __future__ import annotations

import os
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from apps.databelt_api.lakehouse import storage as S
from apps.databelt_api.lakehouse import tables as T
from apps.databelt_api.models.data_platform import LakehouseCommit, LakehouseTable
from apps.databelt_api.services import lineage
from shared.audit.service import AuditService
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.config.settings import get_settings
from shared.db.models.run import Run
from shared.db.models.workspace import Workspace
from shared.db.session import get_session
from shared.runs.service import RunService

router = APIRouter(prefix="/api/v1/storage", tags=["storage"])
Read = Annotated[Principal, Depends(require_permission("pipelines", "read"))]
Manage = Annotated[Principal, Depends(require_permission("pipelines", "write"))]
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
JOB_TYPES = ("lakehouse.optimize", "storage.compact", "storage.vacuum", "storage.retention")


class Destructive(BaseModel):
    dry_run: bool = True
    confirm: str | None = Field(default=None, max_length=200, description="the table's namespace.name, typed back, for a real run")


class VacuumIn(Destructive):
    retention_hours: int = Field(default=S.MIN_VACUUM_HOURS, ge=S.MIN_VACUUM_HOURS, le=24 * 365)


class RetentionIn(Destructive):
    column: str = Field(max_length=100)
    cutoff: str = Field(max_length=40)


def _fqn(t: LakehouseTable) -> str:
    return f"{t.namespace}.{t.name}"


def _warehouse_bytes(ws: uuid.UUID) -> int | None:
    base = get_settings().lakehouse_base_uri.rstrip("/")
    if "://" in base:
        return None  # object store: not measurable from here
    main = os.path.join(base, "warehouse", f"{ws}.duckdb")
    total = os.path.getsize(main) if os.path.exists(main) else 0
    folder = os.path.join(base, "warehouse", str(ws))
    if os.path.isdir(folder):
        total += sum(os.path.getsize(os.path.join(folder, f)) for f in os.listdir(folder) if os.path.isfile(os.path.join(folder, f)))
    return total


def _measure(tables: list[LakehouseTable]) -> dict[uuid.UUID, dict[str, Any]]:
    out = {}
    for t in tables:
        try:
            out[t.id] = S.footprint(t.table_uri).to_dict()
        except Exception as exc:  # a corrupt/missing table shows as an error, not a zero
            out[t.id] = {"exists": False, "error": str(exc)[:300], "files": 0, "bytes": 0, "small_files": 0, "rows": 0, "version": None, "needs_compaction": False}
    return out


def _row(t: LakehouseTable, fp: dict[str, Any]) -> dict[str, Any]:
    return {"id": str(t.id), "fqn": _fqn(t), "namespace": t.namespace, "name": t.name, "layer": t.layer, "format": t.table_format,
            "owner": str(t.created_by) if t.created_by else None, "warehouse_relation": t.warehouse_relation,
            "last_commit_at": t.last_commit_at.isoformat() if t.last_commit_at else None, **fp}


async def _tables(db: AsyncSession, ws: uuid.UUID) -> list[LakehouseTable]:
    return list((await db.execute(select(LakehouseTable).where(LakehouseTable.workspace_id == ws))).scalars().all())


@router.get("/overview")
async def overview(db: Db, principal: Read) -> dict[str, Any]:
    ws = principal.workspace_id
    tables = await _tables(db, ws)
    fps = await run_in_threadpool(_measure, tables)
    layers: dict[str, dict[str, int]] = {}
    for t in tables:
        fp = fps[t.id]
        agg = layers.setdefault(t.layer, {"tables": 0, "bytes": 0, "files": 0, "rows": 0, "small_files": 0})
        agg["tables"] += 1
        for k in ("bytes", "files", "rows", "small_files"):
            agg[k] += int(fp.get(k) or 0)
    since = datetime.now(UTC) - timedelta(days=30)
    day = func.date_trunc("day", LakehouseCommit.created_at)
    growth = (await db.execute(select(day, func.sum(LakehouseCommit.rows_written), func.count()).where(
        LakehouseCommit.workspace_id == ws, LakehouseCommit.created_at >= since).group_by(day).order_by(day))).all()
    workspace = await db.get(Workspace, ws)
    quota_gb = (workspace.entitlements or {}).get("storage_gb") if workspace else None
    wh = await run_in_threadpool(_warehouse_bytes, ws)
    lake_bytes = sum(int(fp.get("bytes") or 0) for fp in fps.values())
    return {
        "measured_at": datetime.now(UTC).isoformat(),
        "lakehouse": {"tables": len(tables), "bytes": lake_bytes, "files": sum(int(fp.get("files") or 0) for fp in fps.values()),
                      "rows": sum(int(fp.get("rows") or 0) for fp in fps.values()),
                      "small_files": sum(int(fp.get("small_files") or 0) for fp in fps.values()),
                      "needs_compaction": sum(1 for fp in fps.values() if fp.get("needs_compaction")),
                      "errors": sum(1 for fp in fps.values() if fp.get("error"))},
        "warehouse": {"bytes": wh, "measurable": wh is not None},
        "layers": layers,
        "growth": [{"day": d.date().isoformat(), "rows_written": int(r or 0), "commits": int(c)} for d, r, c in growth],
        "quota": {"bytes": int(quota_gb * 1024 ** 3), "used_bytes": lake_bytes + (wh or 0)} if quota_gb else None,
        "small_file_bytes": S.SMALL_FILE_BYTES,
    }


@router.get("/tables")
async def inventory(db: Db, principal: Read, layer: Annotated[str | None, Query()] = None, q: Annotated[str | None, Query(max_length=200)] = None,
                    sort: Literal["bytes", "files", "rows", "small_files", "name", "last_commit"] = "bytes",
                    limit: Annotated[int, Query(ge=1, le=200)] = 50, offset: Annotated[int, Query(ge=0)] = 0) -> dict[str, Any]:
    tables = await _tables(db, principal.workspace_id)
    if layer:
        tables = [t for t in tables if t.layer == layer]
    if q:
        tables = [t for t in tables if q.lower() in _fqn(t).lower()]
    fps = await run_in_threadpool(_measure, tables)
    rows = [_row(t, fps[t.id]) for t in tables]
    key = {"name": lambda r: r["fqn"], "last_commit": lambda r: r["last_commit_at"] or ""}.get(sort, lambda r: r.get(sort) or 0)
    rows.sort(key=key, reverse=sort not in ("name",))
    return {"total": len(rows), "items": rows[offset:offset + limit], "measured_at": datetime.now(UTC).isoformat()}


async def _table(db: AsyncSession, ws: uuid.UUID, table_id: uuid.UUID, *, lock: bool = False) -> LakehouseTable:
    stmt = select(LakehouseTable).where(LakehouseTable.id == table_id, LakehouseTable.workspace_id == ws)
    t = (await db.execute(stmt.with_for_update() if lock else stmt)).scalar_one_or_none()
    if t is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Table not found")
    return t


def _run_out(r: Run) -> dict[str, Any]:
    return {"id": str(r.id), "type": r.run_type, "state": r.state.value if hasattr(r.state, "value") else str(r.state),
            "target_id": r.target_id, "output": r.output, "error": r.error, "created_at": r.created_at.isoformat() if r.created_at else None,
            "started_at": r.started_at.isoformat() if r.started_at else None, "finished_at": r.finished_at.isoformat() if r.finished_at else None}


@router.get("/tables/{table_id}")
async def table_detail(table_id: uuid.UUID, db: Db, principal: Read) -> dict[str, Any]:
    t = await _table(db, principal.workspace_id, table_id)
    fp = (await run_in_threadpool(_measure, [t]))[t.id]
    history = await run_in_threadpool(T.history, t.table_uri, limit=20)
    jobs = (await db.execute(select(Run).where(Run.workspace_id == principal.workspace_id, Run.target_id == str(t.id), Run.run_type.in_(JOB_TYPES))
                             .order_by(Run.created_at.desc()).limit(20))).scalars().all()
    deps = await lineage.graph(db, principal.workspace_id, "lakehouse_table", str(t.id))
    cols = (await run_in_threadpool(T.describe, t.table_uri))["columns"]
    return {**_row(t, fp), "columns": cols, "history": history, "jobs": [_run_out(j) for j in jobs], "lineage": deps,
            "measured_at": datetime.now(UTC).isoformat()}


async def _start(db: AsyncSession, principal: Principal, t: LakehouseTable, kind: str) -> tuple[RunService, Run]:
    runs = RunService(db, principal.workspace_id)
    run = await runs.create(run_type=kind, target_type="lakehouse_table", target_id=str(t.id), actor_id=principal.user_id)
    await runs.mark_running(run.id, actor_id=principal.user_id)
    return runs, run


async def _finish(db: AsyncSession, principal: Principal, t: LakehouseTable, runs: RunService, run: Run, kind: str, fn, *args, **kw) -> Any:
    try:
        out = await run_in_threadpool(fn, *args, **kw)
    except (T.LakehouseError, Exception) as exc:  # noqa: BLE001 — every failure is recorded on the run
        await runs.mark_failed(run.id, error=str(exc)[:2000], actor_id=principal.user_id)
        await AuditService(db, principal.workspace_id).record(action=f"{kind}.failed", entity_type="lakehouse_table", entity_id=t.id,
                                                              actor_id=principal.user_id, after={"error": str(exc)[:300]})
        return JSONResponse(status_code=422 if isinstance(exc, T.LakehouseError) else 502,
                            content={"detail": str(exc)[:500], "run_id": str(run.id)})
    if "version" in out:
        t.table_version = out["version"]
    await runs.mark_success(run.id, output=out, actor_id=principal.user_id)
    await AuditService(db, principal.workspace_id).record(action=kind, entity_type="lakehouse_table", entity_id=t.id,
                                                          actor_id=principal.user_id, after={"fqn": _fqn(t), **{k: v for k, v in out.items() if k != "sample"}})
    return {"run_id": str(run.id), **out}


def _need_confirm(t: LakehouseTable, payload: Destructive) -> None:
    if not payload.dry_run and (payload.confirm or "").strip() != _fqn(t):
        raise HTTPException(status.HTTP_409_CONFLICT, f"Type the table name ({_fqn(t)}) to confirm — this can't be undone")


@router.post("/tables/{table_id}/compact")
async def compact(table_id: uuid.UUID, db: Db, principal: Manage) -> Any:
    t = await _table(db, principal.workspace_id, table_id, lock=True)
    if not await run_in_threadpool(T.exists, t.table_uri):
        raise HTTPException(status.HTTP_409_CONFLICT, "This table has no data yet")
    runs, run = await _start(db, principal, t, "storage.compact")
    return await _finish(db, principal, t, runs, run, "storage.compact", T.compact, t.table_uri)


@router.post("/tables/{table_id}/vacuum")
async def vacuum(table_id: uuid.UUID, payload: VacuumIn, db: Db, principal: Manage) -> Any:
    t = await _table(db, principal.workspace_id, table_id, lock=True)
    if payload.dry_run:
        try:
            return await run_in_threadpool(S.vacuum, t.table_uri, retention_hours=payload.retention_hours, dry_run=True)
        except T.LakehouseError as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    _need_confirm(t, payload)
    runs, run = await _start(db, principal, t, "storage.vacuum")
    return await _finish(db, principal, t, runs, run, "storage.vacuum", S.vacuum, t.table_uri, retention_hours=payload.retention_hours, dry_run=False)


@router.post("/tables/{table_id}/retention")
async def retention(table_id: uuid.UUID, payload: RetentionIn, db: Db, principal: Manage) -> Any:
    t = await _table(db, principal.workspace_id, table_id, lock=True)
    if payload.dry_run:
        try:
            return await run_in_threadpool(S.retention, t.table_uri, column=payload.column, cutoff=payload.cutoff, dry_run=True)
        except T.LakehouseError as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    _need_confirm(t, payload)
    runs, run = await _start(db, principal, t, "storage.retention")
    result = await _finish(db, principal, t, runs, run, "storage.retention", S.retention, t.table_uri, column=payload.column, cutoff=payload.cutoff, dry_run=False)
    if isinstance(result, dict):
        t.row_count = result.get("rows_remaining", t.row_count)
    return result


@router.get("/jobs")
async def jobs(db: Db, principal: Read, limit: Annotated[int, Query(ge=1, le=200)] = 50, offset: Annotated[int, Query(ge=0)] = 0) -> dict[str, Any]:
    base = select(Run).where(Run.workspace_id == principal.workspace_id, Run.run_type.in_(JOB_TYPES))
    total = (await db.execute(select(func.count()).select_from(base.subquery()))).scalar_one()
    rows = (await db.execute(base.order_by(Run.created_at.desc()).limit(limit).offset(offset))).scalars().all()
    names = {str(t.id): _fqn(t) for t in await _tables(db, principal.workspace_id)}
    return {"total": total, "items": [{**_run_out(r), "table": names.get(r.target_id or "")} for r in rows]}


__all__ = ["router"]
