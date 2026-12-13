"""Pydantic v2 schemas for DataSource.

None of these carry `encrypted_credential` or any plaintext secret — the
credential is write-only, accepted on create/update and never echoed back
anywhere (global_rule 6).
"""

from __future__ import annotations

import re
import uuid
from datetime import datetime
from typing import Any
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, field_validator

from apps.databelt_api.models.data_source import ConnectorType

# Server-side only: where downloads are cached and which API Kaggle is (F3, F26).
_SERVER_ONLY = ("cache_dir", "api_base")
_UPLOAD_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,199}")


def _safe_config(value: dict[str, Any] | None) -> dict[str, Any] | None:
    if value is None:
        return value
    bad = [k for k in _SERVER_ONLY if k in value]
    if bad:
        raise ValueError(f"{', '.join(bad)} can't be set on a data source")
    path = value.get("file_path")
    if path is not None and (not _UPLOAD_NAME.fullmatch(str(path)) or ".." in str(path)):
        raise ValueError("file_path is the name of a CSV uploaded to this workspace (POST /api/v1/sources/uploads), not a server path")
    url = value.get("url")
    if url is not None:
        # A typo such as "ttps://" used to be saved and fail only when read (BUG-003).
        parts = urlsplit(str(url).strip())
        if parts.scheme.lower() not in ("http", "https") or not parts.hostname:
            raise ValueError("url must start with http:// or https:// followed by a host name")
    return value


class DataSourceCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    connector_type: ConnectorType
    config: dict[str, Any] = Field(default_factory=dict)
    # Accepted here, encrypted by the service, never stored or returned as
    # plaintext beyond this one request.
    credential: str | None = Field(default=None, exclude=True)

    @field_validator("config")
    @classmethod
    def _config_is_safe(cls, value: dict[str, Any] | None) -> dict[str, Any] | None:
        return _safe_config(value)


class DataSourceUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    config: dict[str, Any] | None = None
    credential: str | None = Field(default=None, exclude=True)

    @field_validator("config")
    @classmethod
    def _config_is_safe(cls, value: dict[str, Any] | None) -> dict[str, Any] | None:
        return _safe_config(value)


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
