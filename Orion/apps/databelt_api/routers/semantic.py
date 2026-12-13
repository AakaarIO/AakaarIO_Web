"""The semantic layer — governed metric definitions and the query API.

    GET    /api/v1/semantic/metrics                         catalog
    GET    /api/v1/semantic/metrics/{name}                  definition, versions, where it is served
    POST   /api/v1/semantic/validate                        check a proposed definition against the live warehouse
    POST   /api/v1/semantic/metrics                         create (only if it validates)           semantic:write
    PUT    /api/v1/semantic/metrics/{name}                  publish a new version (only if valid)   semantic:write
    POST   /api/v1/semantic/metrics/{name}/versions/{v}/restore   republish an old version          semantic:write
    DELETE /api/v1/semantic/metrics/{name}?confirm={name}   remove a metric                         semantic:write
    POST   /api/v1/semantic/metrics/{name}/query            run it (structured filters, sandboxed)

`apps.crm_api.routers.analytics` is the other consumer of the same
DB-backed definitions (`semantic_metrics`), so a change published here is
what CRM Analytics returns next. Definitions are validated before they can
be stored: the relation and every column must exist in the workspace's
warehouse with a compatible type, and the compiled query must run.
Versions are immutable (migration 0014); every change is audited.
"""

from __future__ import annotations

import re
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from apps.databelt_api.models.semantic_metric import SemanticMetricRow, SemanticMetricVersion
from apps.databelt_api.schemas.semantic import MetricFilter, MetricQueryRequest, MetricQueryResponse
from apps.databelt_api.semantic.compiler import CompileError, Filter, _predicate, compile_metric_query, standard_literal
from apps.databelt_api.semantic.registry import MetricDefinition, MetricError
from apps.databelt_api.semantic.service import run_metric
from apps.databelt_api.services.semantic_metric import SemanticMetricService
from apps.databelt_api.warehouse.base import WarehouseError
from apps.databelt_api.warehouse.factory import open_warehouse
from shared.audit.service import AuditService
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/semantic", tags=["semantic"])
Read = Annotated[Principal, Depends(require_permission("semantic", "read"))]
Write = Annotated[Principal, Depends(require_permission("semantic", "write"))]
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
IDENT = r"^[A-Za-z_][A-Za-z0-9_]{0,62}$"
NUMERIC = ("TINYINT", "SMALLINT", "INTEGER", "BIGINT", "HUGEINT", "FLOAT", "DOUBLE", "REAL", "DECIMAL", "NUMERIC", "UBIGINT", "UINTEGER", "INT", "UINT", "DECIMAL")


class MetricIn(BaseModel):
    name: str = Field(min_length=1, max_length=100, pattern=r"^[A-Za-z][A-Za-z0-9 _-]{0,99}$")
    description: str = Field(min_length=1, max_length=2000)
    owner: str | None = Field(default=None, max_length=200)
    database: str = Field(pattern=IDENT)
    schema_: str = Field(alias="schema", pattern=IDENT)
    table: str = Field(pattern=IDENT)
    measure_column: str = Field(pattern=IDENT)
    aggregation: Literal["SUM", "COUNT", "AVG", "COUNT_DISTINCT"]
    dimensions: list[str] = Field(default_factory=list, max_length=30)
    filters: list[MetricFilter] = Field(default_factory=list, max_length=30)
    change_note: str | None = Field(default=None, max_length=2000)

    model_config = {"populate_by_name": True}

    def spec(self) -> dict[str, Any]:
        return {"description": self.description, "database": self.database, "schema": self.schema_, "table": self.table,
                "measure_column": self.measure_column, "aggregation": self.aggregation, "dimensions": list(dict.fromkeys(self.dimensions)),
                "filter_spec": [f.model_dump() for f in self.filters]}


def _relation_columns(workspace_id: Any, database: str, schema: str, table: str) -> dict[str, str] | None:
    with open_warehouse(workspace_id, read_only=True) as wh:
        for r in wh.list_relations():
            if r["database"] == database and r["schema"] == schema and r["name"] == table:
                return {c["name"]: c["type"] for c in r["columns"]}
    return None


def _check(workspace_id: Any, m: MetricIn) -> dict[str, Any]:
    """Validate against the live warehouse; preview the value if it runs."""
    errors: list[str] = []
    warnings: list[str] = []
    dims = list(dict.fromkeys(m.dimensions))
    for d in dims:
        if not re.fullmatch(IDENT, d):
            errors.append(f"dimension '{d}' isn't a valid column name")
    try:
        cols = _relation_columns(workspace_id, m.database, m.schema_, m.table)
    except WarehouseError as exc:
        return {"valid": False, "errors": [f"warehouse unavailable: {exc}"], "warnings": [], "sql": None, "preview": None}
    relation = f"{m.database}.{m.schema_}.{m.table}"
    if cols is None:
        errors.append(f"{relation} doesn't exist in this workspace's warehouse — publish a gold table first")
    else:
        if m.measure_column not in cols:
            errors.append(f"{relation} has no column '{m.measure_column}'")
        elif m.aggregation in ("SUM", "AVG") and not cols[m.measure_column].upper().startswith(NUMERIC):
            errors.append(f"{m.aggregation} needs a numeric column; '{m.measure_column}' is {cols[m.measure_column]}")
        for d in dims:
            if d not in cols:
                errors.append(f"{relation} has no column '{d}' (dimension)")
        for f in m.filters:
            if f.column not in cols:
                errors.append(f"{relation} has no column '{f.column}' (filter)")
    filter_sql: list[str] = []
    for f in m.filters:
        try:
            filter_sql.append(_predicate(Filter(f.column, f.op, f.value), {f.column}, standard_literal))
        except CompileError as exc:
            errors.append(str(exc))
    if not dims:
        warnings.append("no dimensions: callers can only get the overall value")
    definition = MetricDefinition(name=m.name, description=m.description, database=m.database, schema=m.schema_, table=m.table,
                                  measure_column=m.measure_column, aggregation=m.aggregation, filters=tuple(filter_sql), dimensions=tuple(dims))
    try:
        sql = compile_metric_query(definition)
    except CompileError as exc:
        return {"valid": False, "errors": [*errors, str(exc)], "warnings": warnings, "sql": None, "preview": None}
    preview = None
    if not errors:
        try:
            result = run_metric(workspace_id, definition)
            preview = {"columns": result.columns, "rows": [list(r) for r in result.rows][:5]}
        except (WarehouseError, CompileError) as exc:
            errors.append(f"the compiled query failed: {exc}")
    return {"valid": not errors, "errors": errors, "warnings": warnings, "sql": sql, "preview": preview,
            "definition": {**m.spec(), "filters": filter_sql}}


def _row_out(r: SemanticMetricRow) -> dict[str, Any]:
    return {"name": r.name, "description": r.description, "aggregation": r.aggregation, "dimensions": list(r.dimensions),
            "relation": f"{r.warehouse_database}.{r.warehouse_schema}.{r.table_name}", "measure_column": r.measure_column,
            "filters": list(r.filters), "owner": r.owner, "status": r.status, "version": r.version,
            "updated_at": r.updated_at.isoformat() if r.updated_at else None}


async def _versions(db: AsyncSession, row: SemanticMetricRow) -> list[SemanticMetricVersion]:
    return list((await db.execute(select(SemanticMetricVersion).where(SemanticMetricVersion.metric_id == row.id,
                                                                      SemanticMetricVersion.workspace_id == row.workspace_id)
                                  .order_by(SemanticMetricVersion.version.desc()))).scalars().all())


async def _get(db: AsyncSession, ws: Any, name: str, *, lock: bool = False) -> SemanticMetricRow:
    stmt = select(SemanticMetricRow).where(SemanticMetricRow.workspace_id == ws, SemanticMetricRow.name == name)
    row = (await db.execute(stmt.with_for_update() if lock else stmt)).scalar_one_or_none()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"No metric named '{name}'")
    return row


# ── read ──────────────────────────────────────────────────────────────────
@router.get("/metrics")
async def list_metrics(db: Db, principal: Read, q: Annotated[str | None, Query(max_length=200)] = None) -> list[dict[str, Any]]:
    out = [_row_out(r) for r in await SemanticMetricService(db, principal.workspace_id).list()]
    if q:
        out = [r for r in out if q.lower() in f"{r['name']} {r['description']} {r['owner'] or ''}".lower()]
    return sorted(out, key=lambda r: r["name"].lower())


@router.get("/metrics/{name}")
async def get_metric(name: str, db: Db, principal: Read) -> dict[str, Any]:
    row = await _get(db, principal.workspace_id, name)
    return {**_row_out(row),
            "served_by": [f"/api/v1/semantic/metrics/{name}/query", f"/api/v1/analytics/metrics/{name}/query (CRM Analytics)"],
            "versions": [{"version": v.version, "definition": v.definition, "change_note": v.change_note,
                          "created_by": str(v.created_by) if v.created_by else None, "created_at": v.created_at.isoformat() if v.created_at else None}
                         for v in await _versions(db, row)]}


@router.post("/validate")
async def validate(payload: MetricIn, principal: Read) -> dict[str, Any]:
    return await run_in_threadpool(_check, principal.workspace_id, payload)


# ── write ─────────────────────────────────────────────────────────────────
def _same(a: dict[str, Any], b: dict[str, Any]) -> bool:
    keys = ("description", "database", "schema", "table", "measure_column", "aggregation", "dimensions", "filters")
    return all(a.get(k) == b.get(k) for k in keys)


async def _publish(db: AsyncSession, principal: Principal, payload: MetricIn, row: SemanticMetricRow | None, note: str | None) -> dict[str, Any]:
    result = await run_in_threadpool(_check, principal.workspace_id, payload)
    if not result["valid"]:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, {"message": "This definition doesn't validate — nothing was published", **result})
    d = result["definition"]
    values = {"description": d["description"], "warehouse_database": d["database"], "warehouse_schema": d["schema"], "table_name": d["table"],
              "measure_column": d["measure_column"], "aggregation": d["aggregation"], "filters": d["filters"], "dimensions": d["dimensions"],
              "owner": payload.owner}
    if row is None:
        row = SemanticMetricRow(workspace_id=principal.workspace_id, created_by=principal.user_id, name=payload.name, version=1, status="published", **values)
        db.add(row)
        await db.flush()
        action = "semantic_metric.created"
    else:
        last = (await _versions(db, row))[:1]
        if last and _same(last[0].definition, d) and row.owner == payload.owner:
            return {"result": "unchanged", "metric": _row_out(row), "validation": result}
        for k, v in values.items():
            setattr(row, k, v)
        row.version += 1
        row.updated_at = datetime.now(UTC)
        action = "semantic_metric.version_published"
    db.add(SemanticMetricVersion(workspace_id=principal.workspace_id, created_by=principal.user_id, metric_id=row.id, version=row.version,
                                 definition=d, change_note=note or payload.change_note))
    await db.flush()
    await AuditService(db, principal.workspace_id).record(action=action, entity_type="semantic_metric", entity_id=row.id, actor_id=principal.user_id,
                                                          after={"name": row.name, "version": row.version, "sql": result["sql"]})
    return {"result": "published", "metric": _row_out(row), "validation": result}


@router.post("/metrics", status_code=status.HTTP_201_CREATED)
async def create_metric(payload: MetricIn, db: Db, principal: Write) -> dict[str, Any]:
    existing = (await db.execute(select(SemanticMetricRow).where(SemanticMetricRow.workspace_id == principal.workspace_id,
                                                                 SemanticMetricRow.name == payload.name))).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, f"A metric named '{payload.name}' already exists — publish a new version instead")
    return await _publish(db, principal, payload, None, payload.change_note or "Created")


@router.put("/metrics/{name}")
async def update_metric(name: str, payload: MetricIn, db: Db, principal: Write) -> dict[str, Any]:
    if payload.name != name:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Renaming a metric would break every caller that queries it by name")
    row = await _get(db, principal.workspace_id, name, lock=True)
    return await _publish(db, principal, payload, row, payload.change_note)


@router.post("/metrics/{name}/versions/{version}/restore")
async def restore_version(name: str, version: int, db: Db, principal: Write) -> dict[str, Any]:
    row = await _get(db, principal.workspace_id, name, lock=True)
    old = next((v for v in await _versions(db, row) if v.version == version), None)
    if old is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such version")
    d = old.definition
    if "filter_spec" not in d and d.get("filters"):
        raise HTTPException(status.HTTP_409_CONFLICT, "This version uses legacy text filters and can't be restored automatically")
    payload = MetricIn(name=name, description=d["description"], owner=row.owner, database=d["database"], schema=d["schema"], table=d["table"],
                       measure_column=d["measure_column"], aggregation=d["aggregation"], dimensions=d.get("dimensions", []),
                       filters=[MetricFilter(**f) for f in d.get("filter_spec", [])])
    return await _publish(db, principal, payload, row, f"Restored version {version}")


@router.delete("/metrics/{name}")
async def delete_metric(name: str, db: Db, principal: Write, confirm: Annotated[str | None, Query()] = None) -> dict[str, Any]:
    row = await _get(db, principal.workspace_id, name, lock=True)
    if confirm != name:
        raise HTTPException(status.HTTP_409_CONFLICT, f"Every caller that queries '{name}' will start failing. Pass confirm={name} to delete it")
    await AuditService(db, principal.workspace_id).record(action="semantic_metric.deleted", entity_type="semantic_metric", entity_id=row.id,
                                                          actor_id=principal.user_id, before=_row_out(row))
    await db.delete(row)
    await db.flush()
    return {"result": "deleted", "name": name}


# ── query ─────────────────────────────────────────────────────────────────
@router.post("/metrics/{name}/query", response_model=MetricQueryResponse)
async def query_metric(name: str, payload: MetricQueryRequest, db: Db, principal: Read) -> MetricQueryResponse:
    try:
        definition = await SemanticMetricService(db, principal.workspace_id).get_definition(name)
        result = await run_in_threadpool(
            run_metric, principal.workspace_id, definition,
            dimensions=payload.dimensions or None, filters=[f.to_filter() for f in payload.filters] or None,
        )
    except MetricError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except (CompileError, WarehouseError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return MetricQueryResponse(columns=result.columns, rows=[list(row) for row in result.rows], row_count=result.row_count)


__all__ = ["router"]
