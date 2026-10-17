"""Billing tables.

  billing_accounts        a user's plan and the price-book version they're on
                          (grandfathering: kept until renewal)
  billing_credit_events   the append-only credit ledger — the single source
                          of truth for credits granted, estimated and used,
                          model mix and internal cost. Rows are never updated.
  pricing_inquiries       plan access requests, Builder waitlist, sales quotes
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import JSON, Column, Text
from sqlmodel import Field, SQLModel


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class BillingAccount(SQLModel, table=True):
    __tablename__ = "billing_accounts"
    user_id: str = Field(primary_key=True, max_length=64)
    plan_id: str = Field(default="start", max_length=32)
    price_book_version: str = Field(max_length=32)
    status: str = Field(default="active", max_length=24)  # active · grace · read_only · suspended
    created_at: datetime = Field(default_factory=_now)
    updated_at: datetime = Field(default_factory=_now)


class CreditEvent(SQLModel, table=True):
    __tablename__ = "billing_credit_events"
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: str = Field(index=True, max_length=64)
    kind: str = Field(max_length=16)          # grant · estimate · usage · topup · expire
    credits: int                              # + grants/top-ups, − usage/expiry; estimates carry the upper bound, 0 effect
    task_id: Optional[str] = Field(default=None, max_length=64)
    estimate_min: Optional[int] = None
    estimate_max: Optional[int] = None
    model_mix: Optional[dict] = Field(default=None, sa_column=Column(JSON))
    cost_inr: Optional[float] = None          # internal model cost — never shown to customers
    plan_id: str = Field(max_length=32)
    note: str = Field(default="", max_length=200)
    at: datetime = Field(default_factory=_now, index=True)


class PricingInquiry(SQLModel, table=True):
    __tablename__ = "pricing_inquiries"
    id: Optional[int] = Field(default=None, primary_key=True)
    kind: str = Field(max_length=16)          # request_access · waitlist · sales
    plan_id: str = Field(max_length=32)
    currency: str = Field(max_length=3)
    interval: str = Field(max_length=8)
    name: str = Field(max_length=120)
    email: str = Field(max_length=200)
    company: str = Field(default="", max_length=160)
    team_size: str = Field(default="", max_length=40)
    interests: Optional[list] = Field(default=None, sa_column=Column(JSON))
    message: str = Field(default="", sa_column=Column(Text))
    user_id: Optional[str] = Field(default=None, max_length=64)
    price_book_version: str = Field(max_length=32)
    status: str = Field(default="new", max_length=16)
    created_at: datetime = Field(default_factory=_now)
