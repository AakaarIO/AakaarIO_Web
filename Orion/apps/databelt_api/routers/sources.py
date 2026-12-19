"""Data Source routes: configure, test connection, discover schema."""

from __future__ import annotations

import re
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.connectors.base import ConnectorError
from apps.databelt_api.schemas.common import PageResponse
from apps.databelt_api.schemas.data_source import (
    ConnectionTestResponse,
    DataSourceCreate,
    DataSourceRead,
    DataSourceUpdate,
    SchemaColumn,
    SchemaDiscoveryResponse,
)
from apps.databelt_api.services.data_source import DataSourceService, InvalidSourceSettingsError
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/sources", tags=["sources"])


@router.post("", response_model=DataSourceRead, status_code=status.HTTP_201_CREATED)
async def create_source(
    payload: DataSourceCreate,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("sources", "write"))],
) -> DataSourceRead:
    try:
        source = await DataSourceService(session, principal.workspace_id).create(
            name=payload.name,
            connector_type=payload.connector_type,
            config=payload.config,
            credential=payload.credential,
            actor_id=principal.user_id,
        )
    except InvalidSourceSettingsError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    return DataSourceRead.model_validate(source)


MAX_UPLOAD_BYTES = 50 * 1024 * 1024


@router.post("/uploads", status_code=status.HTTP_201_CREATED)
async def upload_csv(
    file: Annotated[UploadFile, File()],
    principal: Annotated[Principal, Depends(require_permission("sources", "write"))],
) -> dict[str, object]:
    """Upload a CSV for a CSV data source. It is stored under this workspace's
    own folder with a server-chosen name; that name is the source's file_path
    (security review F3: a CSV source can't name a server path)."""
    from apps.databelt_api.connectors.factory import csv_root

    original = (
        re.sub(
            r"[^A-Za-z0-9_.-]",
            "_",
            (file.filename or "upload.csv").rsplit("/", 1)[-1].rsplit("\\", 1)[-1],
        )[:80].lstrip("._")
        or "upload.csv"
    )
    if not original.lower().endswith(".csv"):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Upload a .csv file")
    root = csv_root(principal.workspace_id)
    root.mkdir(parents=True, exist_ok=True)
    name = f"{uuid.uuid4().hex[:12]}-{original}"
    target, size = root / name, 0
    try:
        with target.open("wb") as out:
            while chunk := await file.read(1 << 20):
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    raise HTTPException(
                        status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "CSV uploads are limited to 50 MB"
                    )
                out.write(chunk)
    except BaseException:
        target.unlink(missing_ok=True)
        raise
    return {"file_path": name, "bytes": size}


@router.get("", response_model=PageResponse[DataSourceRead])
async def list_sources(
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("sources", "read"))],
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PageResponse[DataSourceRead]:
    items, total = await DataSourceService(session, principal.workspace_id).list(
        limit=limit, offset=offset
    )
    return PageResponse(
        items=[DataSourceRead.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{source_id}", response_model=DataSourceRead)
async def get_source(
    source_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("sources", "read"))],
) -> DataSourceRead:
    source = await DataSourceService(session, principal.workspace_id).get(source_id)
    if source is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Data source not found")
    return DataSourceRead.model_validate(source)


@router.patch("/{source_id}", response_model=DataSourceRead)
async def update_source(
    source_id: uuid.UUID,
    payload: DataSourceUpdate,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("sources", "write"))],
) -> DataSourceRead:
    try:
        source = await DataSourceService(session, principal.workspace_id).update(
            source_id,
            actor_id=principal.user_id,
            name=payload.name,
            config=payload.config,
            credential=payload.credential,
        )
    except InvalidSourceSettingsError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    if source is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Data source not found")
    return DataSourceRead.model_validate(source)


@router.delete("/{source_id}", status_code=status.HTTP_204_NO_CONTENT, response_model=None)
async def delete_source(
    source_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("sources", "write"))],
) -> None:
    deleted = await DataSourceService(session, principal.workspace_id).delete(
        source_id, actor_id=principal.user_id
    )
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Data source not found")


@router.post("/{source_id}/test-connection", response_model=ConnectionTestResponse)
async def test_connection(
    source_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("sources", "write"))],
) -> ConnectionTestResponse:
    result = await DataSourceService(session, principal.workspace_id).test_connection(
        source_id, actor_id=principal.user_id
    )
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Data source not found")
    return ConnectionTestResponse(ok=result.ok, message=result.message)


@router.post("/{source_id}/discover-schema", response_model=SchemaDiscoveryResponse)
async def discover_schema(
    source_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("sources", "read"))],
) -> SchemaDiscoveryResponse:
    service = DataSourceService(session, principal.workspace_id)
    try:
        columns = await service.discover_schema(source_id)
    except ConnectorError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    if columns is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Data source not found")
    return SchemaDiscoveryResponse(
        columns=[
            SchemaColumn(name=col.name, data_type=col.data_type, nullable=col.nullable)
            for col in columns
        ]
    )


__all__ = ["router"]
