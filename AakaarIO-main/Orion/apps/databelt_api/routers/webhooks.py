"""Webhook subscription management + a manual delivery trigger for
operators/tests. Real event-driven triggering (e.g. a deal closing calls
`WebhookService.trigger_event` from inside `DealService`) is a later-phase
wiring task — this phase's job was the delivery/retry/DLQ mechanism
itself, proven in `tests/unit/test_webhook_delivery.py`.
"""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.schemas.webhook import (
    WebhookSubscriptionCreate,
    WebhookSubscriptionCreated,
    WebhookSubscriptionRead,
)
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session
from shared.webhooks.service import WebhookService

router = APIRouter(prefix="/api/v1/webhooks", tags=["webhooks"])


@router.post("", response_model=WebhookSubscriptionCreated, status_code=status.HTTP_201_CREATED)
async def create_subscription(
    payload: WebhookSubscriptionCreate,
    session: Annotated[AsyncSession, Depends(get_session)],
    principal: Annotated[Principal, Depends(require_permission("webhooks", "write"))],
) -> WebhookSubscriptionCreated:
    row = await WebhookService(session, principal.workspace_id).create(
        url=payload.url, event_types=payload.event_types, actor_id=principal.user_id
    )
    return WebhookSubscriptionCreated(
        id=row.id,
        url=row.url,
        event_types=row.event_types,
        is_active=row.is_active,
        secret=row.secret,
    )


@router.get("", response_model=list[WebhookSubscriptionRead])
async def list_subscriptions(
    session: Annotated[AsyncSession, Depends(get_session)],
    principal: Annotated[Principal, Depends(require_permission("webhooks", "read"))],
) -> list[WebhookSubscriptionRead]:
    rows = await WebhookService(session, principal.workspace_id).list()
    return [WebhookSubscriptionRead.model_validate(row) for row in rows]


@router.post("/deliver/{subscription_id}", status_code=status.HTTP_202_ACCEPTED)
async def trigger_delivery(
    subscription_id: uuid.UUID,
    principal: Annotated[Principal, Depends(require_permission("webhooks", "write"))],
) -> dict[str, int]:
    from workers.webhook_worker.tasks import deliver_webhook_task

    del principal
    result = deliver_webhook_task.delay(subscription_id=str(subscription_id))
    data = result.result if hasattr(result, "result") and isinstance(result.result, dict) else {}
    return {"processed": data.get("processed", 0), "dlq_count": data.get("dlq_count", 0)}


__all__ = ["router"]
