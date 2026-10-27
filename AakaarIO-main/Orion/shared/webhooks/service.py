"""`WebhookService` — manages subscriptions and enqueues delivery attempts
onto the shared `StreamBroker`; `workers.webhook_worker.delivery
.deliver_pending` (a Celery task) does the actual HTTP delivery, retry,
and DLQ handling, reusing Phase 8's `consume_topic`.
"""

from __future__ import annotations

import secrets
import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from shared.audit.service import AuditService
from shared.db.models.webhook import WebhookSubscription
from shared.streaming.broker import StreamBroker
from shared.webhooks.repository import WebhookSubscriptionRepository
from workers.webhook_worker.delivery import enqueue_delivery


class WebhookService:
    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._session = session
        self._workspace_id = workspace_id
        self._repo = WebhookSubscriptionRepository(session, workspace_id)
        self._audit = AuditService(session, workspace_id)

    async def create(
        self, *, url: str, event_types: list[str], actor_id: uuid.UUID | None
    ) -> WebhookSubscription:
        secret = secrets.token_urlsafe(32)
        row = await self._repo.create(
            url=url, event_types=event_types, secret=secret, created_by=actor_id
        )
        await self._audit.record(
            action="webhook.created",
            entity_type="webhook_subscription",
            entity_id=row.id,
            actor_id=actor_id,
            after={"url": url, "event_types": event_types},
        )
        return row

    async def list(self) -> list[WebhookSubscription]:
        return list(await self._repo.list(limit=500))

    async def trigger_event(
        self, broker: StreamBroker, *, event_type: str, event: dict[str, Any]
    ) -> int:
        """Enqueues a delivery attempt for every active subscription that
        wants this event type. Returns how many were enqueued."""
        subscriptions = await self._repo.list_active_for_event(event_type)
        for subscription in subscriptions:
            enqueue_delivery(
                broker,
                subscription_id=subscription.id,
                url=subscription.url,
                secret=subscription.secret,
                event={"type": event_type, **event},
            )
        return len(subscriptions)


__all__ = ["WebhookService"]
