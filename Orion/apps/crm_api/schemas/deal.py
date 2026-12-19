"""Pydantic v2 schemas for Deal."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from apps.crm_api.models.deal import DealStatus


class DealCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    amount: Decimal = Field(gt=0)
    stage_id: uuid.UUID
    contact_id: uuid.UUID | None = None
    company_id: uuid.UUID | None = None
    owner_id: uuid.UUID | None = None
    expected_close_date: date | None = None
    description: str | None = Field(default=None, max_length=5000)


class DealUpdate(BaseModel):
    """Field-level edits only. Stage/status changes go through /transition,
    which is where revenue and lost-reason rules are enforced."""

    name: str | None = Field(default=None, min_length=1, max_length=200)
    amount: Decimal | None = Field(default=None, gt=0)
    # Sending null clears these; leaving a field out keeps it as it is.
    contact_id: uuid.UUID | None = None
    company_id: uuid.UUID | None = None
    owner_id: uuid.UUID | None = None
    expected_close_date: date | None = None
    description: str | None = Field(default=None, max_length=5000)


class DealTransitionRequest(BaseModel):
    stage_id: uuid.UUID
    # Required by the service only when the target stage is_lost; validated
    # there rather than here, since that depends on the stage's own flag.
    lost_reason: str | None = Field(default=None, max_length=2000)


class DealRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    amount: Decimal
    stage_id: uuid.UUID
    contact_id: uuid.UUID | None
    company_id: uuid.UUID | None
    owner_id: uuid.UUID | None
    expected_close_date: date | None
    description: str | None
    status: DealStatus
    realized_revenue: Decimal | None
    lost_reason: str | None
    closed_at: datetime | None
    created_at: datetime
    updated_at: datetime


__all__ = ["DealCreate", "DealRead", "DealTransitionRequest", "DealUpdate"]
