"""Deal — a Contact/Company's opportunity, moving through PipelineStages
toward Won or Lost."""

from __future__ import annotations

import enum
import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Date, DateTime, Enum, ForeignKey, Numeric, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class DealStatus(str, enum.Enum):
    OPEN = "OPEN"
    WON = "WON"
    LOST = "LOST"


class Deal(WorkspaceEntity):
    __tablename__ = "deals"
    # Idempotent upserts from integrations (e.g. AakaarIO: source "aakaario",
    # id "user:<uid>"). Unique per workspace, so a replayed event updates the
    # same row instead of creating a duplicate.
    __table_args__ = (
        UniqueConstraint(
            "workspace_id",
            "external_source",
            "external_id",
            name="uq_deals_workspace_id_external_source_external_id",
        ),
    )
    external_source: Mapped[str | None] = mapped_column(String(40), nullable=True)
    external_id: Mapped[str | None] = mapped_column(String(160), nullable=True)

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)

    stage_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("pipeline_stages.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    contact_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("contacts.id", ondelete="SET NULL"), nullable=True
    )
    company_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("companies.id", ondelete="SET NULL"), nullable=True
    )
    # Who works the deal, when it is expected to close, and what it covers.
    owner_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    expected_close_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    status: Mapped[DealStatus] = mapped_column(
        Enum(DealStatus, name="deal_status", native_enum=True, validate_strings=True),
        nullable=False,
        default=DealStatus.OPEN,
        server_default=DealStatus.OPEN.value,
        index=True,
    )
    # Set only on Won — the amount realized at close, computed by
    # DealService.transition_stage rather than trusted from client input.
    realized_revenue: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    lost_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<Deal {self.name} {self.status.value}>"


__all__ = ["Deal", "DealStatus"]
