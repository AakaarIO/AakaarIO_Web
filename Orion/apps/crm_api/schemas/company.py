"""Pydantic v2 schemas for Company."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

from apps.crm_api.schemas.common import Phone

Tag = Annotated[str, Field(min_length=1, max_length=40)]


class CompanyCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    domain: str | None = Field(default=None, max_length=255)
    industry: str | None = Field(default=None, max_length=100)
    size: str | None = Field(default=None, max_length=30)
    phone: Phone = Field(default=None, max_length=50)
    headquarters: str | None = Field(default=None, max_length=200)
    status: str | None = Field(default=None, pattern="^(customer|prospect|partner)$")
    owner: str | None = Field(default=None, max_length=120)
    #: The owning teammate; when sent, `owner` is set to their name.
    owner_id: uuid.UUID | None = None
    tags: list[Tag] | None = Field(default=None, max_length=20)


class CompanyUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    domain: str | None = Field(default=None, max_length=255)
    industry: str | None = Field(default=None, max_length=100)
    size: str | None = Field(default=None, max_length=30)
    phone: Phone = Field(default=None, max_length=50)
    headquarters: str | None = Field(default=None, max_length=200)
    status: str | None = Field(default=None, pattern="^(customer|prospect|partner)$")
    owner: str | None = Field(default=None, max_length=120)
    #: The owning teammate; when sent, `owner` is set to their name.
    owner_id: uuid.UUID | None = None
    tags: list[Tag] | None = Field(default=None, max_length=20)


class CompanyRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    domain: str | None
    industry: str | None
    size: str | None
    phone: str | None
    headquarters: str | None
    status: str
    owner: str | None
    owner_id: uuid.UUID | None = None
    tags: list[str]
    created_at: datetime
    updated_at: datetime


__all__ = ["CompanyCreate", "CompanyRead", "CompanyUpdate"]
