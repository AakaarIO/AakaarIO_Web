"""Request/response schemas for API key management."""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict

from shared.db.models.api_key import ApiKeyScope


class ApiKeyCreate(BaseModel):
    name: str
    scope: ApiKeyScope
    rate_limit_per_minute: int = 60


class ApiKeyRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    key_prefix: str
    scope: ApiKeyScope
    is_active: bool
    rate_limit_per_minute: int
    last_used_at: datetime | None


class ApiKeyCreated(BaseModel):
    key: ApiKeyRead
    plaintext_key: str


__all__ = ["ApiKeyCreate", "ApiKeyCreated", "ApiKeyRead"]
