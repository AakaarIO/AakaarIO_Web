"""Deal service.

`transition_stage` is the one piece of real business logic here: moving into
a Won stage computes and persists realized revenue; moving into a Lost stage
requires a reason. Both are enforced here, not at the schema layer, because
the rule depends on the *target stage's* `is_won`/`is_lost` flags, which are
only known once the stage row is loaded.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.company import Company
from apps.crm_api.models.contact import Contact
from apps.crm_api.models.deal import Deal, DealStatus
from apps.crm_api.models.pipeline_stage import PipelineStage
from apps.crm_api.repositories.deal import DealRepository
from apps.crm_api.repositories.pipeline_stage import PipelineStageRepository
from shared.audit.service import AuditService
from shared.db.models.user import User
from shared.db.references import check_references

_REFS = {
    "stage_id": PipelineStage,
    "contact_id": Contact,
    "company_id": Company,
    "owner_id": User,
}
#: Fields an edit may clear by sending null (name and amount can't be empty).
_CLEARABLE = {"contact_id", "company_id", "owner_id", "expected_close_date", "description"}


class UnknownPipelineStageError(LookupError):
    """The target stage does not exist in this workspace."""


class LostReasonRequiredError(ValueError):
    """Moving a Deal into a Lost stage requires `lost_reason`."""


class DealService:
    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._session = session
        self._workspace_id = workspace_id
        self._deals = DealRepository(session, workspace_id)
        self._stages = PipelineStageRepository(session, workspace_id)
        self._audit = AuditService(session, workspace_id)

    # ── reads ─────────────────────────────────────────────────────────────

    async def get(self, deal_id: uuid.UUID) -> Deal | None:
        return await self._deals.get(deal_id)

    async def list(
        self,
        *,
        stage_id: uuid.UUID | None,
        status: DealStatus | None,
        limit: int,
        offset: int,
    ) -> tuple[list[Deal], int]:
        items = list(
            await self._deals.list_filtered(
                stage_id=stage_id, status=status, limit=limit, offset=offset
            )
        )
        total = await self._deals.count_filtered(stage_id=stage_id, status=status)
        return items, total

    # ── writes ────────────────────────────────────────────────────────────

    async def create(self, *, actor_id: uuid.UUID | None, **fields: Any) -> Deal:
        if fields.get("description") is not None:
            fields["description"] = fields["description"].strip() or None
        await check_references(self._session, self._workspace_id, fields, _REFS)
        deal = await self._deals.create(created_by=actor_id, **fields)
        await self._audit.record(
            action="deal.created",
            entity_type="deal",
            entity_id=deal.id,
            actor_id=actor_id,
            after={
                "name": deal.name,
                "amount": str(deal.amount),
                "stage_id": str(deal.stage_id),
                "owner_id": str(deal.owner_id) if deal.owner_id else None,
                "expected_close_date": (
                    deal.expected_close_date.isoformat() if deal.expected_close_date else None
                ),
            },
        )
        return deal

    async def update(
        self, deal_id: uuid.UUID, *, actor_id: uuid.UUID | None, **fields: Any
    ) -> Deal | None:
        before = await self._deals.get(deal_id)
        if before is None:
            return None
        updates = {
            key: value for key, value in fields.items() if value is not None or key in _CLEARABLE
        }
        if "description" in updates and updates["description"] is not None:
            updates["description"] = updates["description"].strip() or None
        await check_references(self._session, self._workspace_id, updates, _REFS)
        updated = await self._deals.update(deal_id, **updates)
        if updated is None:
            return None
        await self._audit.record(
            action="deal.updated", entity_type="deal", entity_id=deal_id, actor_id=actor_id
        )
        return updated

    async def delete(self, deal_id: uuid.UUID, *, actor_id: uuid.UUID | None) -> bool:
        deleted = await self._deals.delete(deal_id)
        if deleted:
            await self._audit.record(
                action="deal.deleted", entity_type="deal", entity_id=deal_id, actor_id=actor_id
            )
        return deleted

    async def transition_stage(
        self,
        deal_id: uuid.UUID,
        *,
        stage_id: uuid.UUID,
        lost_reason: str | None,
        actor_id: uuid.UUID | None,
    ) -> Deal | None:
        deal = await self._deals.get(deal_id)
        if deal is None:
            return None

        stage: PipelineStage | None = await self._stages.get(stage_id)
        if stage is None:
            raise UnknownPipelineStageError(
                f"pipeline stage {stage_id} not found in this workspace"
            )

        updates: dict[str, Any] = {"stage_id": stage.id}
        if stage.is_won:
            updates["status"] = DealStatus.WON
            updates["realized_revenue"] = deal.amount
            updates["closed_at"] = datetime.now(UTC)
            updates["lost_reason"] = None
        elif stage.is_lost:
            if not lost_reason:
                raise LostReasonRequiredError("lost_reason is required when closing a deal as lost")
            updates["status"] = DealStatus.LOST
            updates["lost_reason"] = lost_reason
            updates["closed_at"] = datetime.now(UTC)
            updates["realized_revenue"] = None
        # A non-terminal stage just moves the deal along; status stays OPEN.

        before_snapshot = {
            "stage_id": str(deal.stage_id),
            "status": deal.status.value,
            "realized_revenue": str(deal.realized_revenue) if deal.realized_revenue else None,
        }
        updated = await self._deals.update(deal_id, **updates)
        assert updated is not None  # just fetched within this workspace

        await self._audit.record(
            action="deal.stage_changed",
            entity_type="deal",
            entity_id=deal_id,
            actor_id=actor_id,
            before=before_snapshot,
            after={
                "stage_id": str(updated.stage_id),
                "status": updated.status.value,
                "realized_revenue": (
                    str(updated.realized_revenue) if updated.realized_revenue else None
                ),
                "lost_reason": updated.lost_reason,
            },
        )
        return updated


__all__ = ["DealService", "LostReasonRequiredError", "UnknownPipelineStageError"]
