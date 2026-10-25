"""Billing tables.

  billing_accounts        a user's plan and the price-book version they're on
                          (grandfathering: kept until renewal)
  billing_credit_events   the append-only credit ledger — the single source
                          of truth for credits granted, estimated and used,
                          model mix and internal cost. Rows are never updated.
  pricing_inquiries       plan access requests, Builder waitlist, sales quotes,
                          add-on quotes and purchase requests
  billing_orders · billing_addon_subscriptions · billing_entitlement_events ·
  billing_usage_events    add-on checkout (see the section below)
  billing_provider_events webhook events already processed (de-duplication)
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
    kind: str = Field(max_length=16)          # request_access · waitlist · sales · addon_quote · addon_request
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


# ── add-ons, orders and their audit trail ─────────────────────────────────
#   billing_orders               one checkout (add-ons, a renewal or extra credits); amounts in paise
#   billing_addon_subscriptions  an add-on a user holds, one row per purchase line
#   billing_entitlement_events   append-only: every activation, change, cancellation, expiry and grant
#   billing_usage_events         metered add-on consumption (Nova queries, automation runs)
class BillingOrder(SQLModel, table=True):
    __tablename__ = "billing_orders"
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: str = Field(index=True, max_length=64)
    kind: str = Field(max_length=16)                       # addons · renewal · credits
    lines: list = Field(sa_column=Column(JSON))            # [{addon_id|credits, name, quantity, unit_paise, amount_paise, app_ids, billing}]
    cart_key: str = Field(max_length=200, index=True)      # identical carts reuse one pending order
    subtotal_paise: int
    gst_paise: int
    total_paise: int
    currency: str = Field(default="INR", max_length=3)
    plan_id: str = Field(max_length=32)                    # the plan the order was priced against
    price_book_version: str = Field(max_length=32)
    provider: str = Field(default="razorpay", max_length=16)
    provider_order_id: Optional[str] = Field(default=None, max_length=255, unique=True)  # Razorpay order id · Stripe Checkout Session id
    payment_id: Optional[str] = Field(default=None, max_length=64)
    status: str = Field(default="created", max_length=16)  # created · paid · failed · expired · conflict
    status_note: str = Field(default="", max_length=240)
    created_at: datetime = Field(default_factory=_now)
    paid_at: Optional[datetime] = None


class AddonSubscription(SQLModel, table=True):
    __tablename__ = "billing_addon_subscriptions"
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: str = Field(index=True, max_length=64)
    addon_id: str = Field(max_length=32)
    quantity: int = 1
    app_ids: Optional[list] = Field(default=None, sa_column=Column(JSON))
    status: str = Field(default="active", max_length=16)   # active · expired · cancelled
    source: str = Field(default="order", max_length=16)    # order · contract
    order_id: Optional[int] = None
    period_start: datetime = Field(default_factory=_now)
    period_end: Optional[datetime] = None                  # None for contract grants
    cancel_at_period_end: bool = False
    pending_quantity: Optional[int] = None                 # applied at the next renewal
    created_at: datetime = Field(default_factory=_now)
    updated_at: datetime = Field(default_factory=_now)


class EntitlementEvent(SQLModel, table=True):
    __tablename__ = "billing_entitlement_events"
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: str = Field(index=True, max_length=64)
    kind: str = Field(max_length=24)        # activate · renew · cancel · resume · quantity · expire · credits · contract · conflict
    addon_id: Optional[str] = Field(default=None, max_length=32)
    subscription_id: Optional[int] = None
    order_id: Optional[int] = None
    detail: Optional[dict] = Field(default=None, sa_column=Column(JSON))
    at: datetime = Field(default_factory=_now, index=True)


class UsageEvent(SQLModel, table=True):
    __tablename__ = "billing_usage_events"
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: str = Field(index=True, max_length=64)
    meter: str = Field(max_length=24)       # nova_queries · automation_runs
    quantity: int
    ref: str = Field(default="", max_length=64)
    at: datetime = Field(default_factory=_now, index=True)


class ProviderEvent(SQLModel, table=True):
    """A payment-provider webhook event that was handled. Providers deliver at
    least once; a replay of a stored event id is acknowledged and skipped."""
    __tablename__ = "billing_provider_events"
    id: Optional[int] = Field(default=None, primary_key=True)
    provider: str = Field(max_length=16)
    event_id: str = Field(max_length=255, unique=True)
    type: str = Field(max_length=80)
    order_id: Optional[int] = None
    at: datetime = Field(default_factory=_now)


def migrate(engine) -> list[str]:
    """Changes create_all() can't make on existing databases. Idempotent.

    billing_orders.provider_order_id was VARCHAR(64); Stripe Checkout Session
    ids are longer. SQLite doesn't enforce VARCHAR length, so only Postgres
    needs the change.
    """
    from sqlalchemy import inspect, text

    done = []
    if engine.dialect.name != "postgresql" or not inspect(engine).has_table("billing_orders"):
        return done
    col = next((c for c in inspect(engine).get_columns("billing_orders") if c["name"] == "provider_order_id"), None)
    if col is not None and getattr(col["type"], "length", None) and col["type"].length < 255:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE billing_orders ALTER COLUMN provider_order_id TYPE VARCHAR(255)"))
        done.append("billing_orders.provider_order_id → VARCHAR(255)")
    return done
