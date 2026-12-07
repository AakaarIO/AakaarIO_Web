"""Webhook subscription management + a manual delivery trigger for
operators/tests. Real event-driven triggering (e.g. a deal closing calls
`WebhookService.trigger_event` from inside `DealService`) is a later-phase
wiring task — this phase's job was the delivery/retry/DLQ mechanism
itself, proven in `tests/unit/test_webhook_delivery.py`.
"""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.schemas.webhook import (
    WebhookSubscriptionCreate,
    WebhookSubscriptionCreated,
    WebhookSubscriptionRead,
    WebhookUpdate,
)
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session
from shared.webhooks.repository import WebhookSubscriptionRepository
from shared.webhooks.service import WebhookService

router = APIRouter(prefix="/api/v1/webhooks", tags=["webhooks"])


@router.post("", response_model=WebhookSubscriptionCreated, status_code=status.HTTP_201_CREATED)
async def create_subscription(
    payload: WebhookSubscriptionCreate,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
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
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("webhooks", "read"))],
) -> list[WebhookSubscriptionRead]:
    rows = await WebhookService(session, principal.workspace_id).list()
    return [WebhookSubscriptionRead.of(row) for row in rows]


@router.post("/deliver/{subscription_id}", status_code=status.HTTP_202_ACCEPTED)
async def trigger_delivery(
    subscription_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("webhooks", "write"))],
) -> dict[str, int]:
    from workers.webhook_worker.tasks import deliver_webhook_task

    # Only this workspace's subscriptions (SEC-003: the id alone used to be enough).
    if await WebhookSubscriptionRepository(session, principal.workspace_id).get(subscription_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Subscription not found")
    try:
        result = deliver_webhook_task.delay(subscription_id=str(subscription_id))
    except Exception as exc:  # broker down / not configured: say so instead of a 500
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The delivery worker isn't reachable right now") from exc
    data = result.result if hasattr(result, "result") and isinstance(result.result, dict) else {}
    return {"processed": data.get("processed", 0), "dlq_count": data.get("dlq_count", 0)}


async def _owned(session: AsyncSession, principal: Principal, subscription_id: uuid.UUID):
    row = await WebhookSubscriptionRepository(session, principal.workspace_id).get(subscription_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Subscription not found")
    return row


def _deliver_test(url: str, secret: str) -> dict[str, object]:
    """One signed `orion.test` event, sent now (10 s timeout, URL re-checked,
    no redirects). The result is what the receiver actually answered."""
    import time as _time
    from datetime import UTC, datetime

    from shared.webhooks.sender import HttpSender, WebhookDeliveryError, send
    from shared.webhooks.url_guard import UnsafeWebhookURLError

    started = _time.perf_counter()
    at = datetime.now(UTC).isoformat()
    try:
        send(url, {"event": "orion.test", "message": "Test delivery from ORION"}, secret=secret, transport=HttpSender(timeout=10.0))
        return {"ok": True, "at": at, "ms": round((_time.perf_counter() - started) * 1000), "error": None}
    except (WebhookDeliveryError, UnsafeWebhookURLError) as exc:
        return {"ok": False, "at": at, "ms": round((_time.perf_counter() - started) * 1000), "error": str(exc)[:300]}
    except Exception as exc:  # noqa: BLE001 — network errors: report the class, never the internals
        return {"ok": False, "at": at, "ms": round((_time.perf_counter() - started) * 1000), "error": f"couldn't reach the endpoint ({exc.__class__.__name__})"}


@router.post("/{subscription_id}/test")
async def send_test(
    subscription_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("webhooks", "write"))],
) -> dict[str, object]:
    from starlette.concurrency import run_in_threadpool

    row = await _owned(session, principal, subscription_id)
    result = await run_in_threadpool(_deliver_test, row.url, row.secret)
    row.metadata_ = {**(row.metadata_ or {}), "last_test": result}
    await session.flush()
    return {"subscription_id": str(row.id), **result}


@router.patch("/{subscription_id}", response_model=WebhookSubscriptionRead)
async def update_subscription(
    subscription_id: uuid.UUID,
    payload: WebhookUpdate,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("webhooks", "write"))],
) -> WebhookSubscriptionRead:
    row = await _owned(session, principal, subscription_id)
    row.is_active = payload.is_active
    await session.flush()
    return WebhookSubscriptionRead.of(row)


@router.delete("/{subscription_id}", status_code=status.HTTP_204_NO_CONTENT, response_model=None)
async def delete_subscription(
    subscription_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("webhooks", "write"))],
) -> None:
    row = await _owned(session, principal, subscription_id)
    await session.delete(row)
    await session.flush()


__all__ = ["router"]
