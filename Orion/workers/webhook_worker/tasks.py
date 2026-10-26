"""The Celery task boundary around `deliver_pending` — matches every other
worker in this project: HTTP delivery (with real retry-backoff sleeps)
belongs in the worker process, never inline in a request handler
(global_rule 1).
"""

from __future__ import annotations

import uuid

from shared.queue.celery_app import celery_app
from shared.streaming.factory import build_broker


@celery_app.task(name="webhook.deliver")
def deliver_webhook_task(*, subscription_id: str) -> dict[str, int]:
    from workers.webhook_worker.delivery import deliver_pending

    result = deliver_pending(build_broker(), subscription_id=uuid.UUID(subscription_id))
    return {"processed": result.processed, "dlq_count": result.dlq_count}


__all__ = ["deliver_webhook_task"]
