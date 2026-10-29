"""Lead service.

Owns the one piece of real business logic in this phase's Lead surface:
idempotent conversion into a Contact (and optionally a Company).
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.company import Company
from apps.crm_api.models.contact import Contact
from apps.crm_api.models.lead import Lead, LeadStatus
from apps.crm_api.repositories.company import CompanyRepository
from apps.crm_api.repositories.contact import ContactRepository
from apps.crm_api.repositories.lead import LeadRepository
from shared.audit.service import AuditService
from shared.db.models.user import User
from shared.db.references import check_references

_REFS = {"owner_id": User, "converted_contact_id": Contact, "converted_company_id": Company}


@dataclass(frozen=True, slots=True)
class LeadConversion:
    lead: Lead
    contact: Contact
    company: Company | None
    already_converted: bool


class LeadService:
    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._session = session
        self._workspace_id = workspace_id
        self._leads = LeadRepository(session, workspace_id)
        self._contacts = ContactRepository(session, workspace_id)
        self._companies = CompanyRepository(session, workspace_id)
        self._audit = AuditService(session, workspace_id)

    # ── reads ─────────────────────────────────────────────────────────────

    async def get(self, lead_id: uuid.UUID) -> Lead | None:
        return await self._leads.get(lead_id)

    async def list(
        self,
        *,
        status: LeadStatus | None,
        owner_id: uuid.UUID | None,
        source: str | None,
        limit: int,
        offset: int,
    ) -> tuple[list[Lead], int]:
        items = list(
            await self._leads.list_filtered(
                status=status, owner_id=owner_id, source=source, limit=limit, offset=offset
            )
        )
        total = await self._leads.count_filtered(status=status, owner_id=owner_id, source=source)
        return items, total

    # ── writes ────────────────────────────────────────────────────────────

    async def create(self, *, actor_id: uuid.UUID | None, **fields: Any) -> Lead:
        await check_references(self._session, self._workspace_id, fields, _REFS)
        lead = await self._leads.create(created_by=actor_id, **fields)
        await self._audit.record(
            action="lead.created",
            entity_type="lead",
            entity_id=lead.id,
            actor_id=actor_id,
            after={"email": lead.email, "score": lead.score, "status": lead.status.value},
        )
        return lead

    async def update(
        self, lead_id: uuid.UUID, *, actor_id: uuid.UUID | None, **fields: Any
    ) -> Lead | None:
        before = await self._leads.get(lead_id)
        if before is None:
            return None
        updates = {key: value for key, value in fields.items() if value is not None}
        await check_references(self._session, self._workspace_id, updates, _REFS)
        updated = await self._leads.update(lead_id, **updates)
        if updated is None:
            return None
        await self._audit.record(
            action="lead.updated",
            entity_type="lead",
            entity_id=lead_id,
            actor_id=actor_id,
            before={"status": before.status.value, "score": before.score},
            after={"status": updated.status.value, "score": updated.score},
        )
        return updated

    async def delete(self, lead_id: uuid.UUID, *, actor_id: uuid.UUID | None) -> bool:
        deleted = await self._leads.delete(lead_id)
        if deleted:
            await self._audit.record(
                action="lead.deleted", entity_type="lead", entity_id=lead_id, actor_id=actor_id
            )
        return deleted

    async def convert(
        self, lead_id: uuid.UUID, *, actor_id: uuid.UUID | None
    ) -> LeadConversion | None:
        """Create a Contact (and Company, if `company_name` is set) from this
        Lead. Idempotent: a Lead that already has `converted_contact_id` set
        returns the existing records instead of creating duplicates.
        """
        lead = await self._leads.get(lead_id)
        if lead is None:
            return None

        if lead.converted_contact_id is not None:
            existing_contact = await self._contacts.get(lead.converted_contact_id)
            existing_company = (
                await self._companies.get(lead.converted_company_id)
                if lead.converted_company_id is not None
                else None
            )
            assert existing_contact is not None  # the FK guarantees this row exists
            return LeadConversion(
                lead=lead,
                contact=existing_contact,
                company=existing_company,
                already_converted=True,
            )

        company: Company | None = None
        if lead.company_name:
            company = await self._companies.create(name=lead.company_name, created_by=actor_id)

        contact = await self._contacts.create(
            first_name=lead.first_name,
            last_name=lead.last_name,
            email=lead.email,
            phone=lead.phone,
            company_id=company.id if company is not None else None,
            created_by=actor_id,
        )

        converted_at = datetime.now(UTC)
        updated_lead = await self._leads.update(
            lead_id,
            status=LeadStatus.CONVERTED,
            converted_contact_id=contact.id,
            converted_company_id=company.id if company is not None else None,
            converted_at=converted_at,
        )
        assert updated_lead is not None  # just fetched within this workspace

        await self._audit.record(
            action="lead.converted",
            entity_type="lead",
            entity_id=lead_id,
            actor_id=actor_id,
            before={"status": lead.status.value},
            after={
                "status": LeadStatus.CONVERTED.value,
                "contact_id": str(contact.id),
                "company_id": str(company.id) if company is not None else None,
            },
        )
        return LeadConversion(
            lead=updated_lead, contact=contact, company=company, already_converted=False
        )


__all__ = ["LeadConversion", "LeadService"]
