"""WebhookSubscription repository."""

from __future__ import annotations

from shared.db.models.webhook import WebhookSubscription
from shared.db.repository import WorkspaceScopedRepository


class WebhookSubscriptionRepository(WorkspaceScopedRepository[WebhookSubscription]):
    model = WebhookSubscription

    async def list_active_for_event(self, event_type: str) -> list[WebhookSubscription]:
        rows = await self.list(limit=500)
        return [
            row
            for row in rows
            if row.is_active and (not row.event_types or event_type in row.event_types)
        ]


__all__ = ["WebhookSubscriptionRepository"]
