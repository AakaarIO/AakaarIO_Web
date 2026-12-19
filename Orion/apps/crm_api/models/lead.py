"""Lead — an unqualified prospect, pre-Contact/Company.

`converted_contact_id` / `converted_company_id` are the idempotency guard for
`LeadService.convert`: a non-null value means conversion already happened, so
a second call returns the existing records instead of creating duplicates.
"""

from __future__ import annotations

import enum
import uuid
from datetime import datetime

from sqlalchemy import DateTime, Enum, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class LeadStatus(str, enum.Enum):
    NEW = "NEW"
    CONTACTED = "CONTACTED"
    QUALIFIED = "QUALIFIED"
    DISQUALIFIED = "DISQUALIFIED"
    CONVERTED = "CONVERTED"


class Lead(WorkspaceEntity):
    __tablename__ = "leads"
    # Idempotent upserts from integrations (e.g. AakaarIO: source "aakaario",
    # id "user:<uid>"). Unique per workspace, so a replayed event updates the
    # same row instead of creating a duplicate.
    __table_args__ = (
        UniqueConstraint(
            "workspace_id",
            "external_source",
            "external_id",
            name="uq_leads_workspace_id_external_source_external_id",
        ),
    )
    external_source: Mapped[str | None] = mapped_column(String(40), nullable=True)
    external_id: Mapped[str | None] = mapped_column(String(160), nullable=True)

    first_name: Mapped[str] = mapped_column(String(100), nullable=False)
    last_name: Mapped[str] = mapped_column(String(100), nullable=False)
    email: Mapped[str | None] = mapped_column(String(320), nullable=True, index=True)
    phone: Mapped[str | None] = mapped_column(String(50), nullable=True)
    # Freeform until conversion links a real Company row — a lead is
    # frequently worked before anyone confirms the company's canonical name.
    company_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    source: Mapped[str | None] = mapped_column(String(100), nullable=True)

    status: Mapped[LeadStatus] = mapped_column(
        Enum(LeadStatus, name="lead_status", native_enum=True, validate_strings=True),
        nullable=False,
        default=LeadStatus.NEW,
        server_default=LeadStatus.NEW.value,
        index=True,
    )
    # 0-100. Bounds are enforced at the schema layer (Pydantic), not here —
    # the column itself is the plain integer the automation engine reads.
    score: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0", index=True)

    owner_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )

    converted_contact_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("contacts.id", ondelete="SET NULL"), nullable=True
    )
    converted_company_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("companies.id", ondelete="SET NULL"), nullable=True
    )
    converted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    converted_deal_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("deals.id", ondelete="SET NULL"), nullable=True
    )

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<Lead {self.first_name} {self.last_name} score={self.score}>"


__all__ = ["Lead", "LeadStatus"]
