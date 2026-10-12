from datetime import date, datetime, timedelta, timezone
from enum import Enum
from typing import Optional
from uuid import UUID

from sqlmodel import Field, SQLModel


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Plan(str, Enum):
    """
    Account plan. The builder is open to everyone ("trial" = free builder
    credits); the ORION CRM needs an ORION plan (app/services/billing.py).
    PREMIUM is the legacy name for Pro and is kept for existing rows.
    """
    TRIAL = "trial"
    ORION_TRIAL = "orion_trial"
    ORION_BASIC = "orion_basic"
    ORION_PRO = "orion_pro"
    PREMIUM = "premium"  # legacy; migrated to orion_pro (migration 0005), read as Pro


class User(SQLModel, table=True):
    uid: UUID = Field(unique=True, index=True)
    fullname: str = Field(max_length=128)
    email: str = Field(primary_key=True)
    password: str = Field(max_length=256)

    credits: int = Field(default=250)  # 250 credits (trial period)
    plan: str = Field(default=Plan.TRIAL.value, max_length=16)
    # Billing (ORION). plan_expires_at bounds a trial or a paid period; the
    # Razorpay webhook extends it on each successful charge.
    plan_expires_at: Optional[datetime] = Field(default=None, nullable=True)
    billing_cycle: Optional[str] = Field(default=None, max_length=8, nullable=True)
    billing_currency: Optional[str] = Field(default=None, max_length=3, nullable=True)
    billing_subscription_id: Optional[str] = Field(default=None, max_length=64, nullable=True, index=True)
    orion_trial_used: bool = Field(default=False)
    is_admin: bool = Field(default=False)
    email_verified: bool = Field(default=False)

    # One-time codes are stored as a SHA-256 digest, never in clear. The old
    # defaults ('000000', and an expiry evaluated once at import time) are gone:
    # no code exists until one is issued.
    verification_code: Optional[str] = Field(default=None, max_length=64, nullable=True)
    code_expires_at: Optional[datetime] = Field(default=None, nullable=True)
    code_purpose: Optional[str] = Field(default=None, max_length=16, nullable=True)
    code_attempts: int = Field(default=0)

    twoFA_secret: Optional[str] = Field(default=None, max_length=32, nullable=True)
    # Only True once the owner has proven possession of the authenticator via
    # POST /auth/2fa/{uid}. Login then requires a TOTP code.
    is_2FA_enabled: bool = Field(default=False)

    # Bumped on password change/reset and "sign out everywhere"; tokens carry
    # the version they were minted with, so older tokens stop verifying.
    token_version: int = Field(default=0)

    failed_logins: int = Field(default=0)
    locked_until: Optional[datetime] = Field(default=None, nullable=True)
    # IP-04: logins roll up to one user.active event per user per day.
    last_active_on: Optional[date] = Field(default=None, nullable=True)
    created_at: datetime = Field(default_factory=utcnow)


class Token(SQLModel, table=True):
    uid: UUID = Field(primary_key=True, unique=True)
    owner: UUID = Field(foreign_key="user.uid")
    access_token: str = Field(max_length=512)
    created_at: datetime = Field(default_factory=utcnow)
    expires_at: datetime = Field(default_factory=lambda: utcnow() + timedelta(days=30))


class Prompts(SQLModel, table=True):
    id: int = Field(primary_key=True)
    owner: UUID = Field(foreign_key="user.uid")
    prompt: str = Field(max_length=512)


class CreditLedger(SQLModel, table=True):
    """
    Append-only record of every credit movement (P8). User.credits is the
    running balance; this table is the audit trail and the source of the
    credits.changed integration event.
    """
    __tablename__ = "credit_ledger"

    id: Optional[int] = Field(default=None, primary_key=True)
    user_uid: str = Field(index=True, max_length=36)
    delta: int
    balance_after: int
    reason: str = Field(max_length=64)
    ref: Optional[str] = Field(default=None, max_length=128)
    created_at: datetime = Field(default_factory=utcnow, index=True)


class BillingEvent(SQLModel, table=True):
    """Razorpay webhook ledger: each event id is applied once (retries are safe)."""
    __tablename__ = "billing_events"

    id: Optional[int] = Field(default=None, primary_key=True)
    event_id: str = Field(unique=True, index=True, max_length=64)
    event_type: str = Field(max_length=64)
    user_uid: Optional[str] = Field(default=None, max_length=36, index=True)
    created_at: datetime = Field(default_factory=utcnow)
