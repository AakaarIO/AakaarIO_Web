"""Schema Registry — the contract layer of the Data Belt.

    GET    /api/v1/schemas                          catalog (search ?q=)
    POST   /api/v1/schemas                          register a dataset schema (version 1)
    GET    /api/v1/schemas/{id}                     detail: versions, contract, consumers
    PATCH  /api/v1/schemas/{id}                     description, owner, compatibility, contract
    POST   /api/v1/schemas/{id}/check               compatibility lab: test a proposal, nothing stored
    POST   /api/v1/schemas/{id}/versions            publish a version (or request approval for a breaking one)
    POST   /api/v1/schemas/{id}/versions/{v}/approve|reject   review a pending version (not your own)
    POST   /api/v1/schemas/{id}/versions/{v}/restore          republish an old version as the newest
    GET    /api/v1/schemas/{id}/diff?from=&to=      what changed between two versions
    POST   /api/v1/schemas/{id}/validate            validate records against a version + the contract
    GET    /api/v1/schemas/{id}/impact              downstream tables / warehouse relations (lineage)

Versions are immutable and append-only. A version that breaks the dataset's
compatibility policy is rejected (409) unless the caller asks for approval, in
which case it waits as PENDING_APPROVAL until someone else approves it.
Every change is written to the workspace audit trail.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.connectors.base import ColumnSchema
from apps.databelt_api.models.schema_registry import SchemaRegistryEntry, SchemaVersion
from apps.databelt_api.schema_registry.compat import (
    POLICIES,
    TooManyRowsError,
    check_compatibility,
    records_from_csv,
    validate_columns,
    validate_contract,
    validate_records,
)
from apps.databelt_api.schema_registry.diff import diff_schema
from apps.databelt_api.services import lineage
from shared.audit.service import AuditService
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/schemas", tags=["schema-registry"])
MAX_RECORDS = 1000
Read = Annotated[Principal, Depends(require_permission("sources", "read"))]
Write = Annotated[Principal, Depends(require_permission("sources", "write"))]
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]


class ColumnIn(BaseModel):
    name: str
    data_type: str
    nullable: bool = True


class SchemaCreate(BaseModel):
    dataset_key: str = Field(min_length=1, max_length=300, pattern=r"^[A-Za-z0-9_.:-]+$")
    description: str | None = Field(default=None, max_length=2000)
    owner: str | None = Field(default=None, max_length=200)
    compatibility: str = "BACKWARD"
    columns: list[ColumnIn] = Field(min_length=1, max_length=500)
    contract: dict[str, Any] = Field(default_factory=dict)


class SchemaPatch(BaseModel):
    description: str | None = Field(default=None, max_length=2000)
    owner: str | None = Field(default=None, max_length=200)
    compatibility: str | None = None
    contract: dict[str, Any] | None = None


class VersionIn(BaseModel):
    columns: list[ColumnIn] = Field(min_length=1, max_length=500)
    change_note: str | None = Field(default=None, max_length=2000)
    request_approval: bool = False


class ValidateIn(BaseModel):
    """Rows to check: JSON records, or CSV text read exactly as ingest reads it."""

    records: list[dict[str, Any]] | None = Field(default=None, max_length=MAX_RECORDS)
    csv: str | None = Field(default=None, max_length=5_000_000)
    version: int | None = None

    @model_validator(mode="after")
    def _one_input(self) -> ValidateIn:
        if (self.records is None) == (self.csv is None):
            raise ValueError("send either records or csv")
        return self


def _cols(columns: list[ColumnIn]) -> list[ColumnSchema]:
    try:
        return validate_columns([c.model_dump() for c in columns])
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc


def _as_cols(raw: list[dict[str, Any]]) -> list[ColumnSchema]:
    return [ColumnSchema(name=c["name"], data_type=c["data_type"], nullable=bool(c.get("nullable", True))) for c in raw]


def _dump(cols: list[ColumnSchema]) -> list[dict[str, Any]]:
    return [{"name": c.name, "data_type": c.data_type, "nullable": c.nullable} for c in cols]


def _policy(p: str) -> str:
    p = (p or "").upper()
    if p not in POLICIES:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"compatibility must be one of {', '.join(POLICIES)}")
    return p


async def _entry(db: AsyncSession, ws: uuid.UUID, schema_id: uuid.UUID) -> SchemaRegistryEntry:
    row = (await db.execute(select(SchemaRegistryEntry).where(SchemaRegistryEntry.id == schema_id, SchemaRegistryEntry.workspace_id == ws))).scalar_one_or_none()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Schema not found")
    return row


async def _versions(db: AsyncSession, ws: uuid.UUID, schema_id: uuid.UUID) -> list[SchemaVersion]:
    return list((await db.execute(select(SchemaVersion).where(SchemaVersion.schema_registry_id == schema_id, SchemaVersion.workspace_id == ws)
                                  .order_by(SchemaVersion.version))).scalars().all())


def _published(versions: list[SchemaVersion]) -> list[SchemaVersion]:
    return [v for v in versions if v.status == "PUBLISHED"]


def _version_out(v: SchemaVersion) -> dict[str, Any]:
    return {"version": v.version, "status": v.status, "columns": v.columns, "change_note": v.change_note, "breaking": v.breaking,
            "created_by": str(v.created_by) if v.created_by else None, "created_at": v.created_at.isoformat() if v.created_at else None,
            "reviewed_by": str(v.reviewed_by) if v.reviewed_by else None, "reviewed_at": v.reviewed_at.isoformat() if v.reviewed_at else None}


def _entry_out(e: SchemaRegistryEntry, versions: list[SchemaVersion], consumers: int = 0) -> dict[str, Any]:
    pub = _published(versions)
    return {"id": str(e.id), "dataset_key": e.dataset_key, "description": e.description, "owner": e.owner,
            "compatibility": e.compatibility, "contract": e.contract, "latest_version": pub[-1].version if pub else None,
            "columns": pub[-1].columns if pub else [], "versions": len(versions),
            "pending": sum(1 for v in versions if v.status == "PENDING_APPROVAL"), "consumers": consumers,
            "updated_at": e.updated_at.isoformat() if e.updated_at else None}


async def _consumers(db: AsyncSession, ws: uuid.UUID, schema_id: uuid.UUID) -> int:
    g = await lineage.graph(db, ws, "schema", str(schema_id), direction="down")
    return len(g["nodes"]) - 1


# ── catalog ───────────────────────────────────────────────────────────────
@router.get("")
async def list_schemas(db: Db, principal: Read, q: Annotated[str | None, Query(max_length=200)] = None) -> list[dict[str, Any]]:
    stmt = select(SchemaRegistryEntry).where(SchemaRegistryEntry.workspace_id == principal.workspace_id).order_by(SchemaRegistryEntry.dataset_key)
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(func.lower(SchemaRegistryEntry.dataset_key).like(like) | func.lower(func.coalesce(SchemaRegistryEntry.description, "")).like(like)
                          | func.lower(func.coalesce(SchemaRegistryEntry.owner, "")).like(like))
    out = []
    for e in (await db.execute(stmt)).scalars().all():
        out.append(_entry_out(e, await _versions(db, principal.workspace_id, e.id), await _consumers(db, principal.workspace_id, e.id)))
    return out


@router.post("", status_code=status.HTTP_201_CREATED)
async def register_schema(payload: SchemaCreate, db: Db, principal: Write) -> dict[str, Any]:
    cols = _cols(payload.columns)
    try:
        contract = validate_contract(cols, payload.contract)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    entry = SchemaRegistryEntry(workspace_id=principal.workspace_id, created_by=principal.user_id, dataset_key=payload.dataset_key,
                                description=payload.description, owner=payload.owner, compatibility=_policy(payload.compatibility), contract=contract)
    db.add(entry)
    try:
        await db.flush()
    except IntegrityError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, f"A schema for '{payload.dataset_key}' already exists") from exc
    v1 = SchemaVersion(workspace_id=principal.workspace_id, created_by=principal.user_id, schema_registry_id=entry.id, version=1,
                       columns=_dump(cols), status="PUBLISHED", change_note="Initial version")
    db.add(v1)
    await db.flush()
    await AuditService(db, principal.workspace_id).record(action="schema.registered", entity_type="schema", entity_id=entry.id,
                                                          actor_id=principal.user_id, after={"dataset_key": entry.dataset_key, "version": 1, "compatibility": entry.compatibility})
    await db.refresh(entry)
    return _entry_out(entry, [v1])


@router.get("/{schema_id}")
async def get_schema(schema_id: uuid.UUID, db: Db, principal: Read) -> dict[str, Any]:
    e = await _entry(db, principal.workspace_id, schema_id)
    versions = await _versions(db, principal.workspace_id, schema_id)
    impact = await lineage.graph(db, principal.workspace_id, "schema", str(schema_id), direction="down")
    return {**_entry_out(e, versions, len(impact["nodes"]) - 1), "history": [_version_out(v) for v in reversed(versions)],
            "downstream": [n for n in impact["nodes"] if not n["root"]]}


@router.patch("/{schema_id}")
async def update_schema(schema_id: uuid.UUID, payload: SchemaPatch, db: Db, principal: Write) -> dict[str, Any]:
    e = await _entry(db, principal.workspace_id, schema_id)
    versions = await _versions(db, principal.workspace_id, schema_id)
    before = {"compatibility": e.compatibility, "owner": e.owner, "contract": e.contract}
    if payload.description is not None:
        e.description = payload.description
    if payload.owner is not None:
        e.owner = payload.owner
    if payload.compatibility is not None:
        e.compatibility = _policy(payload.compatibility)
    if payload.contract is not None:
        pub = _published(versions)
        try:
            e.contract = validate_contract(_as_cols(pub[-1].columns), payload.contract)
        except ValueError as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    await db.flush()
    await AuditService(db, principal.workspace_id).record(action="schema.updated", entity_type="schema", entity_id=e.id, actor_id=principal.user_id,
                                                          before=before, after={"compatibility": e.compatibility, "owner": e.owner, "contract": e.contract})
    await db.refresh(e)
    return _entry_out(e, versions)


# ── versions ──────────────────────────────────────────────────────────────
def _assess(e: SchemaRegistryEntry, versions: list[SchemaVersion], cols: list[ColumnSchema]) -> dict[str, Any]:
    pub = _published(versions)
    violations = check_compatibility([(v.version, _as_cols(v.columns)) for v in pub], cols, e.compatibility)
    changes = diff_schema(_as_cols(pub[-1].columns), cols).changes if pub else []
    return {"policy": e.compatibility, "compatible": not violations, "against_version": pub[-1].version if pub else None,
            "violations": [{"rule": v.rule, "column": v.column, "detail": v.detail, "version": v.against_version} for v in violations],
            "changes": [{"kind": c.kind.value, "column": c.column, "detail": c.detail} for c in changes],
            "unchanged": bool(pub) and _dump(cols) == pub[-1].columns}


@router.post("/{schema_id}/check")
async def check_version(schema_id: uuid.UUID, payload: VersionIn, db: Db, principal: Read) -> dict[str, Any]:
    e = await _entry(db, principal.workspace_id, schema_id)
    return _assess(e, await _versions(db, principal.workspace_id, schema_id), _cols(payload.columns))


@router.post("/{schema_id}/versions", status_code=status.HTTP_201_CREATED)
async def publish_version(schema_id: uuid.UUID, payload: VersionIn, db: Db, principal: Write) -> dict[str, Any]:
    e = await _entry(db, principal.workspace_id, schema_id)
    versions = await _versions(db, principal.workspace_id, schema_id)
    cols = _cols(payload.columns)
    a = _assess(e, versions, cols)
    if a["unchanged"]:
        return {"result": "unchanged", "version": _version_out(_published(versions)[-1]), "assessment": a}
    if not a["compatible"] and not payload.request_approval:
        raise HTTPException(status.HTTP_409_CONFLICT, {"message": f"This change breaks the {e.compatibility} policy", **a})
    v = SchemaVersion(workspace_id=principal.workspace_id, created_by=principal.user_id, schema_registry_id=e.id,
                      version=(versions[-1].version if versions else 0) + 1, columns=_dump(cols),
                      status="PUBLISHED" if a["compatible"] else "PENDING_APPROVAL", change_note=payload.change_note, breaking=not a["compatible"])
    db.add(v)
    try:
        await db.flush()
    except IntegrityError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, "Another version was published at the same time — reload and try again") from exc
    await AuditService(db, principal.workspace_id).record(
        action="schema.version_published" if v.status == "PUBLISHED" else "schema.version_proposed", entity_type="schema", entity_id=e.id,
        actor_id=principal.user_id, after={"version": v.version, "status": v.status, "breaking": v.breaking, "note": v.change_note})
    return {"result": "published" if v.status == "PUBLISHED" else "pending_approval", "version": _version_out(v), "assessment": a}


async def _review(schema_id: uuid.UUID, version: int, db: AsyncSession, principal: Principal, approve: bool) -> dict[str, Any]:
    e = await _entry(db, principal.workspace_id, schema_id)
    v = (await db.execute(select(SchemaVersion).where(SchemaVersion.schema_registry_id == e.id, SchemaVersion.version == version,
                                                      SchemaVersion.workspace_id == principal.workspace_id).with_for_update())).scalar_one_or_none()
    if v is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Version not found")
    if v.status != "PENDING_APPROVAL":
        raise HTTPException(status.HTTP_409_CONFLICT, f"Version {version} is {v.status.lower().replace('_', ' ')}, not awaiting approval")
    if v.created_by == principal.user_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "A breaking change has to be approved by someone other than the person who proposed it")
    v.status = "PUBLISHED" if approve else "REJECTED"
    v.reviewed_by, v.reviewed_at = principal.user_id, datetime.now(UTC)
    await db.flush()
    await AuditService(db, principal.workspace_id).record(action=f"schema.version_{'approved' if approve else 'rejected'}", entity_type="schema",
                                                          entity_id=e.id, actor_id=principal.user_id, after={"version": version})
    return _version_out(v)


@router.post("/{schema_id}/versions/{version}/approve")
async def approve_version(schema_id: uuid.UUID, version: int, db: Db, principal: Write) -> dict[str, Any]:
    return await _review(schema_id, version, db, principal, True)


@router.post("/{schema_id}/versions/{version}/reject")
async def reject_version(schema_id: uuid.UUID, version: int, db: Db, principal: Write) -> dict[str, Any]:
    return await _review(schema_id, version, db, principal, False)


@router.post("/{schema_id}/versions/{version}/restore", status_code=status.HTTP_201_CREATED)
async def restore_version(schema_id: uuid.UUID, version: int, db: Db, principal: Write) -> dict[str, Any]:
    """Republish an earlier version's columns as a new version — under the same policy check."""
    versions = await _versions(db, principal.workspace_id, schema_id)
    old = next((v for v in versions if v.version == version and v.status == "PUBLISHED"), None)
    if old is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Only a published version can be restored")
    payload = VersionIn(columns=[ColumnIn(**c) for c in old.columns], change_note=f"Restored version {version}")
    return await publish_version(schema_id, payload, db, principal)


@router.get("/{schema_id}/diff")
async def diff_versions(schema_id: uuid.UUID, db: Db, principal: Read, from_: Annotated[int, Query(alias="from")], to: int) -> dict[str, Any]:
    versions = {v.version: v for v in await _versions(db, principal.workspace_id, schema_id)}
    if from_ not in versions or to not in versions:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Version not found")
    d = diff_schema(_as_cols(versions[from_].columns), _as_cols(versions[to].columns))
    return {"from": from_, "to": to, "changes": [{"kind": c.kind.value, "column": c.column, "detail": c.detail, "breaking": c.is_breaking} for c in d.changes]}


@router.post("/{schema_id}/validate")
async def validate(schema_id: uuid.UUID, payload: ValidateIn, db: Db, principal: Read) -> dict[str, Any]:
    e = await _entry(db, principal.workspace_id, schema_id)
    pub = _published(await _versions(db, principal.workspace_id, schema_id))
    target = next((v for v in pub if v.version == payload.version), None) if payload.version else (pub[-1] if pub else None)
    if target is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such published version")
    cols = _as_cols(target.columns)
    try:
        records = (
            payload.records
            if payload.records is not None
            else records_from_csv(payload.csv or "", cols, max_rows=MAX_RECORDS)
        )
    except TooManyRowsError as exc:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, str(exc)) from exc
    r = validate_records(cols, e.contract or {}, records)
    return {"version": target.version, "total": r.total, "valid": len(r.valid), "rejected": len(r.rejected),
            "errors": [{"row": x["row"], "errors": x["errors"]} for x in r.rejected[:100]]}


@router.get("/{schema_id}/impact")
async def impact(schema_id: uuid.UUID, db: Db, principal: Read) -> dict[str, Any]:
    await _entry(db, principal.workspace_id, schema_id)
    return await lineage.graph(db, principal.workspace_id, "schema", str(schema_id), direction="down")


__all__ = ["router"]
