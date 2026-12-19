"""Pydantic v2 schemas for Lead."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from apps.crm_api.models.lead import LeadStatus
from apps.crm_api.schemas.common import Phone


class LeadCreate(BaseModel):
    first_name: str = Field(min_length=1, max_length=100)
    last_name: str = Field(min_length=1, max_length=100)
    email: str | None = Field(default=None, max_length=320)
    phone: Phone = Field(default=None, max_length=50)
    company_name: str | None = Field(default=None, max_length=200)
    source: str | None = Field(default=None, max_length=100)
    score: int = Field(default=0, ge=0, le=100)
    owner_id: uuid.UUID | None = None


class LeadUpdate(BaseModel):
    first_name: str | None = Field(default=None, min_length=1, max_length=100)
    last_name: str | None = Field(default=None, min_length=1, max_length=100)
    email: str | None = Field(default=None, max_length=320)
    phone: Phone = Field(default=None, max_length=50)
    company_name: str | None = Field(default=None, max_length=200)
    source: str | None = Field(default=None, max_length=100)
    status: LeadStatus | None = None
    score: int | None = Field(default=None, ge=0, le=100)
    owner_id: uuid.UUID | None = None


class LeadRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    first_name: str
    last_name: str
    email: str | None
    phone: str | None
    company_name: str | None
    source: str | None
    status: LeadStatus
    score: int
    owner_id: uuid.UUID | None
    converted_contact_id: uuid.UUID | None
    converted_company_id: uuid.UUID | None
    converted_at: datetime | None
    converted_deal_id: uuid.UUID | None = None
    created_at: datetime
    updated_at: datetime


class ConvertDeal(BaseModel):
    """The deal to open while converting (optional)."""

    name: str = Field(min_length=1, max_length=200)
    amount: Decimal = Field(gt=0)
    stage_id: uuid.UUID | None = None
    expected_close_date: date | None = None


class LeadConvertRequest(BaseModel):
    """Optional body for POST /leads/{id}/convert. Without one: contact (and
    company) only, as before."""

    deal: ConvertDeal | None = None


class LeadConversionResult(BaseModel):
    """Response for POST /leads/{id}/convert."""

    lead: LeadRead
    contact_id: uuid.UUID
    company_id: uuid.UUID | None
    deal_id: uuid.UUID | None = None
    already_converted: bool
    #: An existing contact (same email) / company (same name) was linked, not a new one.
    reused_contact: bool = False
    reused_company: bool = False


__all__ = [
    "ConvertDeal",
    "LeadConversionResult",
    "LeadConvertRequest",
    "LeadCreate",
    "LeadRead",
    "LeadUpdate",
]
