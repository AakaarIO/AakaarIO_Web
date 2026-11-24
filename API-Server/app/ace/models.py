# app/ace/models.py
# AakaarIO Credit Engine (ACE) — tables.
#
# Money is stored in integer PICO units (1e-12 of a USD / INR): exact on both
# SQLite (whose NUMERIC is a float) and Postgres, and fine-grained enough that
# a single token at $0.10 per million is representable. Credits are integers.
#
# The credit ledger itself is the existing `billing_credit_events` table,
# extended with ACE's columns (app/billing/models.py) — there is one ledger.

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional
from uuid import uuid4

from sqlalchemy import BigInteger, CheckConstraint, Column, UniqueConstraint
from sqlmodel import JSON, Field, SQLModel

PICO = 10**12


def now() -> datetime:
    """Naive UTC, like app/billing: SQLite compares datetimes as text, so every
    stored value must use the same form."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid4().hex}"


def _big(**kw) -> Column:
    return Column(BigInteger, nullable=False, **kw)


# ── task lifecycle ────────────────────────────────────────────────────────
class TaskStatus:
    CREATED = "CREATED"
    ESTIMATED = "ESTIMATED"
    RESERVED = "RESERVED"
    QUEUED = "QUEUED"
    RUNNING = "RUNNING"
    PAUSED = "PAUSED"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"
    SETTLING = "SETTLING"
    SETTLED = "SETTLED"
    REFUNDED = "REFUNDED"
    PARTIALLY_REFUNDED = "PARTIALLY_REFUNDED"

    OPEN = (CREATED, ESTIMATED, RESERVED, QUEUED, RUNNING, PAUSED)
    FINISHED = (COMPLETED, FAILED, CANCELLED)          # outcome known, money not yet settled
    CLOSED = (SETTLED, REFUNDED, PARTIALLY_REFUNDED)   # money settled


class Wallet(SQLModel, table=True):
    """The lockable balance of one billing account. Changed only by conditional
    UPDATEs in the same transaction as the ledger row that explains them."""
    __tablename__ = "ace_wallets"
    __table_args__ = (
        CheckConstraint("available_credits >= 0", name="ck_ace_wallet_available"),
        CheckConstraint("reserved_credits >= 0", name="ck_ace_wallet_reserved"),
    )

    id: str = Field(default_factory=lambda: new_id("wal"), primary_key=True, max_length=40)
    owner_id: str = Field(unique=True, index=True, max_length=64)      # billing account (user id)
    workspace_id: str = Field(max_length=64)                           # = owner_id: no workspace model yet
    available_credits: int = Field(default=0)
    reserved_credits: int = Field(default=0)
    lifetime_granted: int = Field(default=0)
    lifetime_consumed: int = Field(default=0)
    version: int = Field(default=0)
    created_at: datetime = Field(default_factory=now)
    updated_at: datetime = Field(default_factory=now)


class Task(SQLModel, table=True):
    __tablename__ = "ace_tasks"

    id: str = Field(default_factory=lambda: new_id("tsk"), primary_key=True, max_length=40)
    trace_id: str = Field(default_factory=lambda: uuid4().hex, index=True, max_length=40)
    idempotency_key: Optional[str] = Field(default=None, unique=True, max_length=120)
    owner_id: str = Field(index=True, max_length=64)                   # whose wallet pays
    user_id: str = Field(index=True, max_length=64)                    # who asked
    workspace_id: str = Field(max_length=64)
    project_id: Optional[str] = Field(default=None, index=True, max_length=120)
    action: str = Field(max_length=48)                                 # e.g. design.generate_ui, boss.run
    task_type: str = Field(default="CREATE", max_length=16)            # intent class
    complexity: str = Field(default="MEDIUM", max_length=12)
    status: str = Field(default=TaskStatus.CREATED, index=True, max_length=20)
    estimated_credits: int = 0
    reserved_credits: int = 0
    actual_credits: int = 0           # what the measured usage costs, before the reservation cap
    captured_credits: int = 0
    released_credits: int = 0
    uncaptured_credits: int = 0       # actual above the authorised reservation: absorbed, never taken
    refunded_credits: int = 0
    estimated_cost_usd_pico: int = Field(default=0, sa_column=_big(default=0))
    actual_cost_usd_pico: int = Field(default=0, sa_column=_big(default=0))
    actual_cost_inr_pico: int = Field(default=0, sa_column=_big(default=0))
    currency: str = Field(default="INR", max_length=3)
    policy_version: Optional[str] = Field(default=None, max_length=40)   # pinned at reservation
    fx_version: Optional[str] = Field(default=None, max_length=40)       # pinned at reservation
    fx_micro: int = Field(default=0, sa_column=_big(default=0))
    billed_cost_usd_pico: int = Field(default=0, sa_column=_big(default=0))
    outcome: Optional[str] = Field(default=None, max_length=32)        # success · user_cancel · platform_failure · …
    failure_reason: str = Field(default="", max_length=300)
    breakdown: Optional[dict] = Field(default=None, sa_column=Column(JSON))
    heartbeat_at: Optional[datetime] = None
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    settled_at: Optional[datetime] = None
    created_at: datetime = Field(default_factory=now, index=True)
    updated_at: datetime = Field(default_factory=now)


class Estimate(SQLModel, table=True):
    __tablename__ = "ace_estimates"

    id: Optional[int] = Field(default=None, primary_key=True)
    task_id: str = Field(unique=True, max_length=40)
    intent: str = Field(max_length=16)
    complexity: str = Field(max_length=12)
    agents: list = Field(default_factory=list, sa_column=Column(JSON))
    est_fresh_tokens: int = 0
    est_cached_tokens: int = 0
    est_output_tokens: int = 0
    route: Optional[dict] = Field(default=None, sa_column=Column(JSON))
    est_cost_usd_pico: int = Field(default=0, sa_column=_big(default=0))
    est_credits: int = 0
    max_credits: int = 0
    confidence_pct: int = 0
    estimator_version: str = Field(max_length=24)
    meta: Optional[dict] = Field(default=None, sa_column=Column(JSON))
    created_at: datetime = Field(default_factory=now)


class Reservation(SQLModel, table=True):
    __tablename__ = "ace_reservations"
    __table_args__ = (
        CheckConstraint("reserved_credits >= 0", name="ck_ace_res_reserved"),
        CheckConstraint("captured_credits + released_credits <= reserved_credits", name="ck_ace_res_balance"),
    )

    id: str = Field(default_factory=lambda: new_id("res"), primary_key=True, max_length=40)
    wallet_id: str = Field(index=True, max_length=40)
    task_id: str = Field(unique=True, max_length=40)
    idempotency_key: str = Field(unique=True, max_length=120)
    reserved_credits: int = 0
    captured_credits: int = 0
    released_credits: int = 0
    status: str = Field(default="HELD", index=True, max_length=12)     # HELD · SETTLED · RELEASED
    expires_at: Optional[datetime] = None
    created_at: datetime = Field(default_factory=now)
    updated_at: datetime = Field(default_factory=now)


class Invocation(SQLModel, table=True):
    """One model call. Written as soon as the call returns (or fails), so usage is
    durable even if the process dies before settlement."""
    __tablename__ = "ace_invocations"

    id: Optional[int] = Field(default=None, primary_key=True)
    invocation_key: str = Field(unique=True, max_length=120)          # dedupes repeated reports
    task_id: Optional[str] = Field(default=None, index=True, max_length=40)
    agent: str = Field(default="unknown", max_length=48)
    provider: str = Field(max_length=24)
    model: str = Field(max_length=96)
    provider_request_id: Optional[str] = Field(default=None, max_length=120)
    status: str = Field(max_length=12)                                 # SUCCEEDED · FAILED · UNCERTAIN
    usage_source: str = Field(max_length=12)                           # PROVIDER · ESTIMATED · NONE
    fresh_input_tokens: int = 0
    cached_input_tokens: int = 0
    output_tokens: int = 0
    price_id: Optional[int] = None
    price_version: Optional[str] = Field(default=None, max_length=40)
    price_source: str = Field(default="BOOK", max_length=12)           # BOOK · FALLBACK
    fx_version: Optional[str] = Field(default=None, max_length=40)
    fx_micro: int = Field(default=0, sa_column=_big(default=0))         # INR per USD × 1e6
    cost_usd_pico: int = Field(default=0, sa_column=_big(default=0))
    cost_inr_pico: int = Field(default=0, sa_column=_big(default=0))
    # What the customer is billed for this call: the actual cost, or the same
    # tokens priced at the policy's reference profile (cost_basis = PROFILE).
    billed_usd_pico: int = Field(default=0, sa_column=_big(default=0))
    billable: bool = True
    # What kind of usage this row is (credit architecture §4.3 / §12.1):
    #   MODEL     tokens of a model call                         → credits
    #   TOOL      a metered tool call (search, code run, …)      → credits
    #   MEDIA     image / audio / video generation               → credits
    #   EXTERNAL  a third-party API the agent paid for           → credits
    #   INFRA     hosting, storage, domains, bandwidth (Type C)  → tracked and shown,
    #             never inside AI credits
    category: str = Field(default="MODEL", max_length=12)
    # An internal retry (provider retry after a bad answer, an output-format
    # re-prompt, a Boss / Bolt correction loop): recorded at full cost for
    # FinOps, absorbed by AakaarIO — never billed to the customer (§11).
    absorbed: bool = False
    retry_reason: str = Field(default="", max_length=48)
    error: str = Field(default="", max_length=240)
    started_at: Optional[datetime] = None
    completed_at: datetime = Field(default_factory=now)


class ModelPrice(SQLModel, table=True):
    """Provider list prices, versioned. Rows are never edited once a transaction used
    them: an update retires the row and inserts a new version."""
    __tablename__ = "ace_model_prices"
    __table_args__ = (UniqueConstraint("provider", "model", "version", name="uq_ace_price_version"),)

    id: Optional[int] = Field(default=None, primary_key=True)
    provider: str = Field(index=True, max_length=24)
    model: str = Field(index=True, max_length=96)
    version: str = Field(max_length=40)
    currency: str = Field(default="USD", max_length=3)
    fresh_input_pico_per_token: int = Field(sa_column=_big())
    cached_input_pico_per_token: int = Field(sa_column=_big())
    output_pico_per_token: int = Field(sa_column=_big())
    status: str = Field(default="ACTIVE", max_length=12)               # ACTIVE · RETIRED · DRAFT
    verified: bool = False                                              # False = planning assumption
    note: str = Field(default="", max_length=240)
    effective_from: datetime = Field(default_factory=now)
    effective_until: Optional[datetime] = None
    created_by: str = Field(default="seed", max_length=64)
    created_at: datetime = Field(default_factory=now)


class FxRate(SQLModel, table=True):
    __tablename__ = "ace_fx_rates"
    __table_args__ = (UniqueConstraint("base", "quote", "version", name="uq_ace_fx_version"),)

    id: Optional[int] = Field(default=None, primary_key=True)
    base: str = Field(default="USD", max_length=3)
    quote: str = Field(default="INR", max_length=3)
    rate_micro: int = Field(sa_column=_big())                           # quote per base × 1e6
    version: str = Field(max_length=40)
    status: str = Field(default="ACTIVE", max_length=12)
    note: str = Field(default="", max_length=240)
    effective_from: datetime = Field(default_factory=now)
    created_by: str = Field(default="seed", max_length=64)
    created_at: datetime = Field(default_factory=now)


class CreditPolicy(SQLModel, table=True):
    """How measured cost becomes credits, and what failures cost. Production
    settlement refuses to use a policy that isn't APPROVED."""
    __tablename__ = "ace_credit_policies"

    id: Optional[int] = Field(default=None, primary_key=True)
    version: str = Field(unique=True, max_length=40)
    inr_per_credit_pico: int = Field(sa_column=_big())                 # ₹ of measured cost per credit
    min_credits_per_task: int = 1
    rounding: str = Field(default="CEIL", max_length=8)                # CEIL (once per task)
    cost_basis: str = Field(default="ACTUAL", max_length=12)           # ACTUAL · PROFILE
    basis_profile: Optional[str] = Field(default=None, max_length=120) # provider/model used when PROFILE
    fallback_price: str = Field(default="anthropic/claude-sonnet-5", max_length=120)
    reservation_ttl_minutes: int = 30
    failure_policy: dict = Field(default_factory=dict, sa_column=Column(JSON))
    status: str = Field(default="DRAFT", index=True, max_length=12)    # DRAFT · APPROVED · RETIRED
    approved_by: Optional[str] = Field(default=None, max_length=64)
    approved_at: Optional[datetime] = None
    note: str = Field(default="", max_length=400)
    created_by: str = Field(default="seed", max_length=64)
    created_at: datetime = Field(default_factory=now)


class Adjustment(SQLModel, table=True):
    __tablename__ = "ace_adjustments"

    id: Optional[int] = Field(default=None, primary_key=True)
    wallet_id: str = Field(index=True, max_length=40)
    task_id: Optional[str] = Field(default=None, max_length=40)
    adjustment_type: str = Field(max_length=16)                        # CREDIT · DEBIT · REFUND · REVERSAL
    credits: int
    reason: str = Field(max_length=400)
    approved_by: str = Field(max_length=64)
    idempotency_key: str = Field(unique=True, max_length=120)
    balance_before: int = 0
    balance_after: int = 0
    created_at: datetime = Field(default_factory=now)
