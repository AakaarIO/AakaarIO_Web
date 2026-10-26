"""Lakehouse — governed Delta tables in Bronze / Silver / Gold.

    GET    /api/v1/lakehouse/tables                    catalog (?layer=, ?q=)
    POST   /api/v1/lakehouse/tables                    create a table bound to a registered schema
    GET    /api/v1/lakehouse/tables/{id}               detail: columns, Delta state, commits, lineage
    GET    /api/v1/lakehouse/tables/{id}/preview       rows (?version= time travel, ?limit=)
    GET    /api/v1/lakehouse/tables/{id}/history       Delta commit log
    POST   /api/v1/lakehouse/tables/{id}/ingest        validated, idempotent batch (JSON records or CSV)
    POST   /api/v1/lakehouse/tables/{id}/promote       bronze → silver → gold (dedupe / filter / aggregate)
    POST   /api/v1/lakehouse/tables/{id}/publish       gold → warehouse relation lakehouse.<namespace>.<name>
    POST   /api/v1/lakehouse/tables/{id}/optimize      compact small files (row count verified)

Every write is a durable Run, an audit entry and lineage, and carries an
idempotency key: a retried request returns the first commit instead of
writing the batch twice — checked in the catalog and again in the Delta log
itself, so it holds even if the API died between the two commits.
"""

from __future__ import annotations

import csv
import io
import uuid
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from apps.databelt_api.connectors.base import ColumnSchema
from apps.databelt_api.lakehouse import tables as T
from apps.databelt_api.lakehouse.paths import layer_path
from apps.databelt_api.models.data_platform import LAYERS, LakehouseCommit, LakehouseTable
from apps.databelt_api.models.schema_registry import SchemaRegistryEntry, SchemaVersion
from apps.databelt_api.schema_registry.compat import validate_records
from apps.databelt_api.services import lineage
from apps.databelt_api.warehouse.base import ColumnDef, WarehouseError
from apps.databelt_api.warehouse.factory import open_warehouse
from shared.audit.service import AuditService
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session
from shared.runs.service import RunService

router = APIRouter(prefix="/api/v1/lakehouse", tags=["lakehouse"])
MAX_RECORDS = 10_000
MAX_CSV_BYTES = 5_000_000
WAREHOUSE_DB = "lakehouse"
NEXT_LAYER = {"bronze": "silver", "silver": "gold"}

Read = Annotated[Principal, Depends(require_permission("pipelines", "read"))]
Manage = Annotated[Principal, Depends(require_permission("pipelines", "write"))]
Ingest = Annotated[Principal, Depends(require_permission("ingestion", "write"))]
Db = Annotated[AsyncSession, Depends(get_session)]
Key = Field(min_length=8, max_length=120, pattern=r"^[A-Za-z0-9_.:-]+$")


class TableCreate(BaseModel):
    namespace: str = Field(pattern=T.IDENT.pattern)
    name: str = Field(pattern=T.IDENT.pattern)
    layer: Literal["bronze", "silver", "gold"] = "bronze"
    schema_id: uuid.UUID
    description: str | None = Field(default=None, max_length=2000)


class IngestIn(BaseModel):
    idempotency_key: str = Key
    records: list[dict[str, Any]] | None = Field(default=None, max_length=MAX_RECORDS)
    csv: str | None = Field(default=None, max_length=MAX_CSV_BYTES)
    mode: Literal["append", "overwrite"] = "append"
    source: str | None = Field(default=None, max_length=200, description="where the batch came from, for lineage")


class Metric(BaseModel):
    fn: str
    column: str | None = None
    as_: str | None = Field(default=None, alias="as")


class PromoteIn(BaseModel):
    idempotency_key: str = Key
    dedupe_on: list[str] = Field(default_factory=list, max_length=20)
    order_by: str | None = None
    drop_nulls: list[str] = Field(default_factory=list, max_length=50)
    group_by: list[str] = Field(default_factory=list, max_length=20)
    metrics: list[Metric] = Field(default_factory=list, max_length=30)
    target_name: str | None = Field(default=None, pattern=T.IDENT.pattern)

    def spec(self) -> dict[str, Any]:
        return {"dedupe_on": self.dedupe_on, "order_by": self.order_by, "drop_nulls": self.drop_nulls, "group_by": self.group_by,
                "metrics": [{"fn": m.fn, "column": m.column, "as": m.as_} for m in self.metrics]}


class KeyIn(BaseModel):
    idempotency_key: str = Key


# ── helpers ───────────────────────────────────────────────────────────────
def _fqn(t: LakehouseTable) -> str:
    return f"{t.namespace}.{t.name}"


def _node(t: LakehouseTable) -> tuple[str, str, str]:
    return ("lakehouse_table", str(t.id), f"{_fqn(t)} · {t.layer}")


def _out(t: LakehouseTable) -> dict[str, Any]:
    return {"id": str(t.id), "namespace": t.namespace, "name": t.name, "fqn": _fqn(t), "layer": t.layer, "format": t.table_format,
            "schema_id": str(t.schema_registry_id) if t.schema_registry_id else None, "description": t.description,
            "row_count": t.row_count, "table_version": t.table_version,
            "last_commit_at": t.last_commit_at.isoformat() if t.last_commit_at else None,
            "warehouse_relation": t.warehouse_relation, "published_at": t.published_at.isoformat() if t.published_at else None,
            "created_at": t.created_at.isoformat() if t.created_at else None}


def _commit_out(c: LakehouseCommit) -> dict[str, Any]:
    return {"id": str(c.id), "operation": c.operation, "idempotency_key": c.idempotency_key, "run_id": str(c.run_id) if c.run_id else None,
            "rows_written": c.rows_written, "rows_rejected": c.rows_rejected, "table_version": c.table_version,
            "schema_version": c.schema_version, "created_at": c.created_at.isoformat() if c.created_at else None}


async def _table(db: AsyncSession, ws: uuid.UUID, table_id: uuid.UUID, *, lock: bool = False) -> LakehouseTable:
    stmt = select(LakehouseTable).where(LakehouseTable.id == table_id, LakehouseTable.workspace_id == ws)
    row = (await db.execute(stmt.with_for_update() if lock else stmt)).scalar_one_or_none()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Table not found")
    return row


async def _schema(db: AsyncSession, ws: uuid.UUID, schema_id: uuid.UUID) -> tuple[SchemaRegistryEntry, SchemaVersion]:
    entry = (await db.execute(select(SchemaRegistryEntry).where(SchemaRegistryEntry.id == schema_id, SchemaRegistryEntry.workspace_id == ws))).scalar_one_or_none()
    if entry is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Schema not found")
    v = (await db.execute(select(SchemaVersion).where(SchemaVersion.schema_registry_id == entry.id, SchemaVersion.workspace_id == ws,
                                                      SchemaVersion.status == "PUBLISHED").order_by(SchemaVersion.version.desc()).limit(1))).scalar_one_or_none()
    if v is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "This schema has no published version")
    return entry, v


async def _replay(db: AsyncSession, t: LakehouseTable, key: str) -> LakehouseCommit | None:
    return (await db.execute(select(LakehouseCommit).where(LakehouseCommit.table_id == t.id, LakehouseCommit.idempotency_key == key))).scalar_one_or_none()


async def _commit(db: AsyncSession, principal: Principal, t: LakehouseTable, *, key: str, run_id: uuid.UUID, operation: str,
                  info: T.CommitInfo, rejected: int = 0, schema_version: int | None = None) -> LakehouseCommit:
    state = await run_in_threadpool(T.describe, t.table_uri)
    t.row_count, t.table_version, t.last_commit_at = state["row_count"], state["version"], datetime.now(UTC)
    c = LakehouseCommit(workspace_id=principal.workspace_id, created_by=principal.user_id, table_id=t.id, idempotency_key=key, run_id=run_id,
                        operation=operation, rows_written=info.rows, rows_rejected=rejected, table_version=info.version, schema_version=schema_version)
    db.add(c)
    await db.flush()
    return c


def _failed(run_id: uuid.UUID, code: int, message: str, **extra: Any) -> JSONResponse:
    # A JSONResponse (not an exception) so the FAILED run and its audit entry are committed.
    return JSONResponse(status_code=code, content={"detail": message, "run_id": str(run_id), **extra})


def _from_csv(text: str, columns: list[ColumnSchema]) -> list[dict[str, Any]]:
    """CSV cells are text; convert each to its declared type where it cleanly
    can. Anything that doesn't convert stays text, so validation rejects the
    row with a reason instead of the cell being silently dropped."""
    types = {c.name: c.data_type for c in columns}
    out = []
    for row in csv.DictReader(io.StringIO(text)):
        rec: dict[str, Any] = {}
        for k, v in row.items():
            if k is None:
                continue
            v = (v or "").strip()
            dt = types.get(k)
            if v == "":
                rec[k] = None
            elif dt == "integer" and v.lstrip("-").isdigit():
                rec[k] = int(v)
            elif dt == "float":
                try:
                    rec[k] = float(v)
                except ValueError:
                    rec[k] = v
            elif dt == "boolean" and v.lower() in ("true", "false", "1", "0", "yes", "no"):
                rec[k] = v.lower() in ("true", "1", "yes")
            else:
                rec[k] = v
        out.append(rec)
        if len(out) > MAX_RECORDS:
            raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, f"a batch can hold at most {MAX_RECORDS} rows")
    return out


# ── catalog ───────────────────────────────────────────────────────────────
@router.get("/tables")
async def list_tables(db: Db, principal: Read, layer: Annotated[str | None, Query()] = None,
                      q: Annotated[str | None, Query(max_length=200)] = None) -> list[dict[str, Any]]:
    stmt = select(LakehouseTable).where(LakehouseTable.workspace_id == principal.workspace_id)
    if layer:
        stmt = stmt.where(LakehouseTable.layer == layer)
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(func.lower(LakehouseTable.namespace + "." + LakehouseTable.name).like(like))
    rows = (await db.execute(stmt.order_by(LakehouseTable.namespace, LakehouseTable.name, LakehouseTable.layer))).scalars().all()
    return [_out(t) for t in rows]


@router.post("/tables", status_code=status.HTTP_201_CREATED)
async def create_table(payload: TableCreate, db: Db, principal: Manage) -> dict[str, Any]:
    entry, _ = await _schema(db, principal.workspace_id, payload.schema_id)
    t = LakehouseTable(workspace_id=principal.workspace_id, created_by=principal.user_id, namespace=payload.namespace, name=payload.name,
                       layer=payload.layer, schema_registry_id=entry.id, description=payload.description,
                       table_uri=layer_path(principal.workspace_id, f"{payload.namespace}/{payload.name}", payload.layer))
    db.add(t)
    try:
        await db.flush()
    except IntegrityError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, f"{payload.namespace}.{payload.name} already has a {payload.layer} table") from exc
    await lineage.record(db, principal.workspace_id, src=("schema", str(entry.id), entry.dataset_key), dst=_node(t),
                         relation="governs", actor_id=principal.user_id)
    await AuditService(db, principal.workspace_id).record(action="lakehouse.table_created", entity_type="lakehouse_table", entity_id=t.id,
                                                          actor_id=principal.user_id, after={"fqn": _fqn(t), "layer": t.layer, "schema": entry.dataset_key})
    await db.refresh(t)
    return _out(t)


@router.get("/tables/{table_id}")
async def get_table(table_id: uuid.UUID, db: Db, principal: Read) -> dict[str, Any]:
    t = await _table(db, principal.workspace_id, table_id)
    state = await run_in_threadpool(T.describe, t.table_uri)
    commits = (await db.execute(select(LakehouseCommit).where(LakehouseCommit.table_id == t.id).order_by(LakehouseCommit.created_at.desc()).limit(25))).scalars().all()
    graph = await lineage.graph(db, principal.workspace_id, "lakehouse_table", str(t.id))
    schema = None
    if t.schema_registry_id:
        try:
            entry, v = await _schema(db, principal.workspace_id, t.schema_registry_id)
            schema = {"id": str(entry.id), "dataset_key": entry.dataset_key, "version": v.version, "compatibility": entry.compatibility}
        except HTTPException:
            schema = None
    return {**_out(t), "delta": state, "schema": schema, "commits": [_commit_out(c) for c in commits], "lineage": graph}


@router.get("/tables/{table_id}/preview")
async def preview(table_id: uuid.UUID, db: Db, principal: Read, version: Annotated[int | None, Query(ge=0)] = None,
                  limit: Annotated[int, Query(ge=1, le=500)] = 100) -> dict[str, Any]:
    t = await _table(db, principal.workspace_id, table_id)
    try:
        data = await run_in_threadpool(T.read, t.table_uri, version=version, limit=limit)
    except T.LakehouseError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from exc
    rows = data.to_pylist()
    return {"version": version if version is not None else t.table_version, "columns": data.column_names,
            "rows": [[(v.isoformat() if isinstance(v, datetime) else v) for v in r.values()] for r in rows], "row_count": len(rows)}


@router.get("/tables/{table_id}/history")
async def table_history(table_id: uuid.UUID, db: Db, principal: Read) -> list[dict[str, Any]]:
    t = await _table(db, principal.workspace_id, table_id)
    return await run_in_threadpool(T.history, t.table_uri)


# ── writes ────────────────────────────────────────────────────────────────
@router.post("/tables/{table_id}/ingest")
async def ingest(table_id: uuid.UUID, payload: IngestIn, db: Db, principal: Ingest) -> Any:
    t = await _table(db, principal.workspace_id, table_id, lock=True)  # one writer per table
    prior = await _replay(db, t, payload.idempotency_key)
    if prior is not None:
        return {"result": "replayed", "commit": _commit_out(prior), "table": _out(t)}
    if t.schema_registry_id is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "This table has no registered schema to validate against")
    if (payload.records is None) == (payload.csv is None):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Send either records or csv")
    entry, version = await _schema(db, principal.workspace_id, t.schema_registry_id)
    cols = [ColumnSchema(name=c["name"], data_type=c["data_type"], nullable=bool(c.get("nullable", True))) for c in version.columns]
    records = payload.records if payload.records is not None else _from_csv(payload.csv or "", cols)
    if not records:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "The batch is empty")

    runs = RunService(db, principal.workspace_id)
    run = await runs.create(run_type="lakehouse.ingest", target_type="lakehouse_table", target_id=str(t.id), actor_id=principal.user_id)
    await runs.mark_running(run.id, actor_id=principal.user_id)
    report = validate_records(cols, entry.contract or {}, records)
    errors = [{"row": r["row"], "errors": r["errors"]} for r in report.rejected[:100]]
    if not report.valid:
        await runs.mark_failed(run.id, error="every row failed validation", output={"rejected": len(report.rejected)}, actor_id=principal.user_id)
        return _failed(run.id, 422, "No row passed validation — nothing was written", rejected=len(report.rejected), errors=errors)
    try:
        info = await run_in_threadpool(T.write, t.table_uri, T.to_arrow(report.valid, cols), key=payload.idempotency_key,
                                       mode=payload.mode, operation="ingest")
    except (T.LakehouseError, ValueError) as exc:
        await runs.mark_failed(run.id, error=str(exc)[:2000], actor_id=principal.user_id)
        return _failed(run.id, 502, str(exc)[:500])
    c = await _commit(db, principal, t, key=payload.idempotency_key, run_id=run.id, operation="ingest", info=info,
                      rejected=len(report.rejected), schema_version=version.version)
    if payload.source:
        await lineage.record(db, principal.workspace_id, src=("source", payload.source, payload.source), dst=_node(t),
                             relation="ingested_into", actor_id=principal.user_id, run_id=run.id)
    out = {"rows_written": info.rows, "rows_rejected": len(report.rejected), "table_version": info.version, "schema_version": version.version,
           "replayed_from_delta_log": info.replayed}
    await runs.mark_success(run.id, output=out, actor_id=principal.user_id)
    await AuditService(db, principal.workspace_id).record(action="lakehouse.ingested", entity_type="lakehouse_table", entity_id=t.id,
                                                          actor_id=principal.user_id, after={**out, "key": payload.idempotency_key})
    return {"result": "replayed" if info.replayed else "committed", "run_id": str(run.id), "commit": _commit_out(c),
            "validation": {"total": report.total, "valid": len(report.valid), "rejected": len(report.rejected), "errors": errors}, "table": _out(t)}


@router.post("/tables/{table_id}/promote")
async def promote(table_id: uuid.UUID, payload: PromoteIn, db: Db, principal: Manage) -> Any:
    src = await _table(db, principal.workspace_id, table_id, lock=True)
    if src.layer not in NEXT_LAYER:
        raise HTTPException(status.HTTP_409_CONFLICT, "Gold is the top layer — publish it to the warehouse instead")
    layer = NEXT_LAYER[src.layer]
    name = payload.target_name or src.name
    dst = (await db.execute(select(LakehouseTable).where(LakehouseTable.workspace_id == principal.workspace_id, LakehouseTable.namespace == src.namespace,
                                                         LakehouseTable.name == name, LakehouseTable.layer == layer).with_for_update())).scalar_one_or_none()
    if dst is None:
        dst = LakehouseTable(workspace_id=principal.workspace_id, created_by=principal.user_id, namespace=src.namespace, name=name, layer=layer,
                             schema_registry_id=src.schema_registry_id if not (payload.group_by or payload.metrics) else None,
                             description=f"Promoted from {_fqn(src)} · {src.layer}",
                             table_uri=layer_path(principal.workspace_id, f"{src.namespace}/{name}", layer))
        db.add(dst)
        await db.flush()
    prior = await _replay(db, dst, payload.idempotency_key)
    if prior is not None:
        return {"result": "replayed", "commit": _commit_out(prior), "table": _out(dst)}

    runs = RunService(db, principal.workspace_id)
    run = await runs.create(run_type="lakehouse.promote", target_type="lakehouse_table", target_id=str(dst.id), actor_id=principal.user_id)
    await runs.mark_running(run.id, actor_id=principal.user_id)
    try:
        source = await run_in_threadpool(T.read, src.table_uri)
        result = await run_in_threadpool(T.transform, source, payload.spec())
        info = await run_in_threadpool(T.write, dst.table_uri, result, key=payload.idempotency_key, mode="overwrite", operation="promote")
    except T.LakehouseError as exc:
        await runs.mark_failed(run.id, error=str(exc)[:2000], actor_id=principal.user_id)
        return _failed(run.id, 422, str(exc)[:500])
    c = await _commit(db, principal, dst, key=payload.idempotency_key, run_id=run.id, operation="promote", info=info)
    await lineage.record(db, principal.workspace_id, src=_node(src), dst=_node(dst), relation="promoted_to", actor_id=principal.user_id, run_id=run.id)
    out = {"from": f"{_fqn(src)} · {src.layer}", "to": f"{_fqn(dst)} · {layer}", "rows_in": source.num_rows, "rows_out": result.num_rows,
           "table_version": info.version, "spec": payload.spec()}
    await runs.mark_success(run.id, output=out, actor_id=principal.user_id)
    await AuditService(db, principal.workspace_id).record(action="lakehouse.promoted", entity_type="lakehouse_table", entity_id=dst.id,
                                                          actor_id=principal.user_id, after=out)
    return {"result": "replayed" if info.replayed else "committed", "run_id": str(run.id), "commit": _commit_out(c), "rows_in": source.num_rows,
            "rows_out": result.num_rows, "table": _out(dst)}


def _publish(ws: uuid.UUID, namespace: str, name: str, records: list[dict[str, Any]], columns: list[dict[str, str]]) -> int:
    with open_warehouse(ws) as wh:
        wh.create_database(WAREHOUSE_DB)
        wh.create_schema(WAREHOUSE_DB, namespace)
        wh.create_table(WAREHOUSE_DB, namespace, name, [ColumnDef(c["name"], c["data_type"]) for c in columns])
        return wh.load_records(WAREHOUSE_DB, namespace, name, records)


@router.post("/tables/{table_id}/publish")
async def publish(table_id: uuid.UUID, db: Db, principal: Manage) -> Any:
    t = await _table(db, principal.workspace_id, table_id, lock=True)
    if t.layer != "gold":
        raise HTTPException(status.HTTP_409_CONFLICT, "Only gold tables are published to the warehouse — promote this one first")
    runs = RunService(db, principal.workspace_id)
    run = await runs.create(run_type="warehouse.publish", target_type="lakehouse_table", target_id=str(t.id), actor_id=principal.user_id)
    await runs.mark_running(run.id, actor_id=principal.user_id)
    relation = f"{WAREHOUSE_DB}.{t.namespace}.{t.name}"
    try:
        state = await run_in_threadpool(T.describe, t.table_uri)
        data = await run_in_threadpool(T.read, t.table_uri)
        loaded = await run_in_threadpool(_publish, principal.workspace_id, t.namespace, t.name, data.to_pylist(), state["columns"])
    except (T.LakehouseError, WarehouseError) as exc:
        await runs.mark_failed(run.id, error=str(exc)[:2000], actor_id=principal.user_id)
        return _failed(run.id, 502, f"Publish failed: {str(exc)[:400]}")
    if loaded != state["row_count"]:
        await runs.mark_failed(run.id, error=f"loaded {loaded} of {state['row_count']} rows", actor_id=principal.user_id)
        return _failed(run.id, 502, f"Publish incomplete: loaded {loaded} of {state['row_count']} rows")
    t.warehouse_relation, t.published_at = relation, datetime.now(UTC)
    await lineage.record(db, principal.workspace_id, src=_node(t), dst=("warehouse_relation", relation, relation), relation="published_as",
                         actor_id=principal.user_id, run_id=run.id)
    out = {"relation": relation, "rows": loaded, "table_version": state["version"]}
    await runs.mark_success(run.id, output=out, actor_id=principal.user_id)
    await AuditService(db, principal.workspace_id).record(action="warehouse.published", entity_type="lakehouse_table", entity_id=t.id,
                                                          actor_id=principal.user_id, after=out)
    await db.flush()
    return {"result": "published", "run_id": str(run.id), **out, "table": _out(t)}


@router.post("/tables/{table_id}/optimize")
async def optimize(table_id: uuid.UUID, db: Db, principal: Manage) -> Any:
    t = await _table(db, principal.workspace_id, table_id, lock=True)
    if not await run_in_threadpool(T.exists, t.table_uri):
        raise HTTPException(status.HTTP_409_CONFLICT, "This table has no data yet")
    runs = RunService(db, principal.workspace_id)
    run = await runs.create(run_type="lakehouse.optimize", target_type="lakehouse_table", target_id=str(t.id), actor_id=principal.user_id)
    await runs.mark_running(run.id, actor_id=principal.user_id)
    try:
        out = await run_in_threadpool(T.compact, t.table_uri)
    except Exception as exc:  # compaction verification or deltalake error
        await runs.mark_failed(run.id, error=str(exc)[:2000], actor_id=principal.user_id)
        return _failed(run.id, 502, f"Optimize failed: {str(exc)[:400]}")
    t.table_version = out["version"]
    await runs.mark_success(run.id, output=out, actor_id=principal.user_id)
    await AuditService(db, principal.workspace_id).record(action="lakehouse.optimized", entity_type="lakehouse_table", entity_id=t.id,
                                                          actor_id=principal.user_id, after=out)
    return {"result": "optimized", "run_id": str(run.id), **out}


__all__ = ["LAYERS", "router"]
