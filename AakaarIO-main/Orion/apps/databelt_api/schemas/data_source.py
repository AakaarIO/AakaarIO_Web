"""Pydantic v2 schemas for DataSource.

None of these carry `encrypted_credential` or any plaintext secret — the
credential is write-only, accepted on create/update and never echoed back
anywhere (global_rule 6).
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from apps.databelt_api.models.data_source import ConnectorType


class DataSourceCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    connector_type: ConnectorType
    config: dict[str, Any] = Field(default_factory=dict)
    # Accepted here, encrypted by the service, never stored or returned as
    # plaintext beyond this one request.
    credential: str | None = Field(default=None, exclude=True)


class DataSourceUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    config: dict[str, Any] | None = None
    credential: str | None = Field(default=None, exclude=True)


class DataSourceRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    connector_type: ConnectorType
    config: dict[str, Any]
    has_credential: bool
    last_test_at: datetime | None
    last_test_ok: bool | None
    last_test_message: str | None
    created_at: datetime
    updated_at: datetime


class ConnectionTestResponse(BaseModel):
    ok: bool
    message: str


class SchemaColumn(BaseModel):
    name: str
    data_type: str
    nullable: bool


class SchemaDiscoveryResponse(BaseModel):
    columns: list[SchemaColumn]


__all__ = [
    "ConnectionTestResponse",
    "DataSourceCreate",
    "DataSourceRead",
    "DataSourceUpdate",
    "SchemaColumn",
    "SchemaDiscoveryResponse",
]
