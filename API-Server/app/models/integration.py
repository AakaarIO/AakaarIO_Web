# app/models/integration.py
# P4 — transactional outbox for the Orion integration (Agent 6).
#
# A domain change and its integration event are committed in ONE transaction:
# the caller adds an IntegrationOutbox row to the same session it is already
# writing with. The relay (app/workers/outbox_relay.py) ships unsent rows to
# Orion in id order. There is no dual write, so a crash can never lose an event.

from datetime import datetime, timezone
from typing import Optional
from uuid import UUID

from sqlalchemy import BigInteger, Column, Index, Integer
from sqlmodel import JSON, Field, SQLModel


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class IntegrationOutbox(SQLModel, table=True):
    __tablename__ = "integration_outbox"
    __table_args__ = (
        # The relay only ever scans unsent rows; keep that index tiny.
        Index("ix_integration_outbox_unsent", "id", postgresql_where="sent_at IS NULL"),
    )

    # BIGSERIAL on Postgres: the relay cursor. Never an in-process counter (P3).
    id: Optional[int] = Field(
        default=None,
        sa_column=Column(BigInteger().with_variant(Integer, "sqlite"), primary_key=True, autoincrement=True),
    )
    event_id: UUID = Field(unique=True, index=True)
    event_type: str = Field(max_length=64, index=True)
    tenant_key: str = Field(max_length=64, index=True)
    envelope: dict = Field(default_factory=dict, sa_column=Column(JSON, nullable=False))
    created_at: datetime = Field(default_factory=utcnow)
    sent_at: Optional[datetime] = Field(default=None, nullable=True, index=True)
    attempts: int = Field(default=0)
    last_error: Optional[str] = Field(default=None, max_length=500, nullable=True)
