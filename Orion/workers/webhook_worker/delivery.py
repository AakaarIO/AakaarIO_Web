"""Webhook delivery — reuses `workers.streaming_worker.pipeline.consume
_topic` wholesale rather than reimplementing retry/backoff/DLQ: a webhook
delivery attempt is structurally identical to a streaming message's `write`
stage (both are "call something external, retry with backoff on failure,
DLQ after the budget is exhausted"), so publishing each delivery attempt
onto a per-subscription topic and consuming it with the same pure engine
gets the "retried with visibly increasing backoff, lands in DLQ after max
attempts" acceptance criterion for free, already proven correct in
Phase 8's tests.
"""

from __future__ import annotations

import base64
import time
import uuid
from collections.abc import Callable
from typing import Any

from shared.streaming.broker import StreamBroker
from shared.webhooks.sender import HttpSender, Transport, WebhookDeliveryError, send
from workers.streaming_worker.pipeline import ConsumeResult, PipelineStages, consume_topic


def topic_for(subscription_id: uuid.UUID) -> str:
    return f"webhook.{subscription_id}"


def dlq_topic_for(subscription_id: uuid.UUID) -> str:
    return f"{topic_for(subscription_id)}.dlq"


def enqueue_delivery(
    broker: StreamBroker,
    *,
    subscription_id: uuid.UUID,
    url: str,
    secret: str,
    event: dict[str, Any],
) -> int:
    from shared.security.vault import CredentialVault

    # The signing secret rides the broker encrypted (vault envelope), never in
    # clear: broker storage (Kafka, the file broker) is not a secret store.
    sealed = base64.b64encode(CredentialVault().encrypt(secret).to_bytes()).decode()
    delivery_id = str(uuid.uuid4())
    return broker.publish(
        topic_for(subscription_id),
        key=delivery_id,
        payload={"url": url, "secret_enc": sealed, "event": {"delivery_id": delivery_id, **event}},
    )


def _secret_of(payload: dict[str, Any]) -> str:
    if "secret_enc" in payload:
        from shared.security.vault import CredentialVault, EncryptedSecret

        return CredentialVault().decrypt(
            EncryptedSecret.from_bytes(base64.b64decode(payload["secret_enc"]))
        )
    return str(payload["secret"])  # messages enqueued before this change


def _write_stage(transport: Transport) -> Any:
    def write(payload: dict[str, Any]) -> None:
        send(payload["url"], payload["event"], secret=_secret_of(payload), transport=transport)

    return write


def deliver_pending(
    broker: StreamBroker,
    *,
    subscription_id: uuid.UUID,
    max_attempts: int = 5,
    backoff_base: float = 1.0,
    transport: Transport | None = None,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> ConsumeResult:
    """Delivers every pending event for one subscription. `backoff_base`
    defaults to a real, visible 1-second base (doubling per attempt) in
    production; tests pass a smaller value plus a recording `sleep_fn` to
    assert the backoff grows without actually waiting."""
    stages = PipelineStages(
        validate=lambda p: None,
        transform=lambda p: p,
        quality_gate=lambda p: None,
        write=_write_stage(transport or HttpSender()),
    )
    return consume_topic(
        broker,
        topic=topic_for(subscription_id),
        dlq_topic=dlq_topic_for(subscription_id),
        group="webhook-delivery",
        stages=stages,
        max_attempts=max_attempts,
        backoff_base=backoff_base,
        sleep_fn=sleep_fn,
    )


__all__ = [
    "WebhookDeliveryError",
    "deliver_pending",
    "dlq_topic_for",
    "enqueue_delivery",
    "topic_for",
]
