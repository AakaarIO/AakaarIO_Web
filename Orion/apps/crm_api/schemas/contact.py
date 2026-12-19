"""Pydantic v2 schemas for Contact."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

from apps.crm_api.schemas.common import Phone

Tag = Annotated[str, Field(min_length=1, max_length=40)]


class ContactCreate(BaseModel):
    first_name: str = Field(min_length=1, max_length=100)
    last_name: str = Field(min_length=1, max_length=100)
    email: str | None = Field(default=None, max_length=320)
    phone: Phone = Field(default=None, max_length=50)
    title: str | None = Field(default=None, max_length=150)
    company_id: uuid.UUID | None = None
    status: str | None = Field(default=None, pattern="^(customer|prospect|partner)$")
    owner: str | None = Field(default=None, max_length=120)
    #: The owning teammate; when sent, `owner` is set to their name.
    owner_id: uuid.UUID | None = None
    tags: list[Tag] | None = Field(default=None, max_length=20)


class ContactUpdate(BaseModel):
    first_name: str | None = Field(default=None, min_length=1, max_length=100)
    last_name: str | None = Field(default=None, min_length=1, max_length=100)
    email: str | None = Field(default=None, max_length=320)
    phone: Phone = Field(default=None, max_length=50)
    title: str | None = Field(default=None, max_length=150)
    company_id: uuid.UUID | None = None
    status: str | None = Field(default=None, pattern="^(customer|prospect|partner)$")
    owner: str | None = Field(default=None, max_length=120)
    #: The owning teammate; when sent, `owner` is set to their name.
    owner_id: uuid.UUID | None = None
    tags: list[Tag] | None = Field(default=None, max_length=20)


class ContactRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    first_name: str
    last_name: str
    email: str | None
    phone: str | None
    title: str | None
    company_id: uuid.UUID | None
    status: str
    owner: str | None
    owner_id: uuid.UUID | None = None
    tags: list[str]
    created_at: datetime
    updated_at: datetime


__all__ = ["ContactCreate", "ContactRead", "ContactUpdate"]
