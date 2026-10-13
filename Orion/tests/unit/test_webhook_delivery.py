"""Phase 9's webhook acceptance criterion: a 500-returning endpoint is
retried with visibly increasing backoff and lands in the DLQ after the
configured max attempts — proven directly against a real `FileStreamBroker`
by reusing Phase 8's already-proven `consume_topic` retry/DLQ mechanism.
"""

from __future__ import annotations

import uuid
from pathlib import Path

from shared.streaming.file_broker import FileStreamBroker
from workers.webhook_worker.delivery import deliver_pending, dlq_topic_for, enqueue_delivery


class _AlwaysFails:
    def post(self, url: str, *, content: bytes, headers: dict[str, str]) -> int:
        return 500


class _SucceedsOnThirdTry:
    def __init__(self) -> None:
        self.attempts = 0

    def post(self, url: str, *, content: bytes, headers: dict[str, str]) -> int:
        self.attempts += 1
        return 200 if self.attempts >= 3 else 500


def test_a_500_response_is_retried_with_increasing_backoff_then_dlqd(tmp_path: Path) -> None:
    broker = FileStreamBroker(str(tmp_path))

    subscription_id = uuid.uuid4()
    enqueue_delivery(
        broker,
        subscription_id=subscription_id,
        url="https://example.com/hook",
        secret="s3cr3t",
        event={"type": "deal.won", "id": 1},
    )

    sleeps: list[float] = []
    result = deliver_pending(
        broker,
        subscription_id=subscription_id,
        max_attempts=3,
        backoff_base=0.01,
        transport=_AlwaysFails(),
        sleep_fn=sleeps.append,
    )

    assert result.dlq_count == 1
    assert result.processed == 0
    assert sleeps == sorted(sleeps)
    assert len(set(sleeps)) == len(sleeps)  # every retry waited strictly longer
    assert all(sleeps[i] < sleeps[i + 1] for i in range(len(sleeps) - 1))

    dlq_messages = broker.read_from(dlq_topic_for(subscription_id), offset=0)
    assert len(dlq_messages) == 1
    assert dlq_messages[0].payload["attempts"] == 3
    assert "500" in dlq_messages[0].payload["error"]


def test_a_delivery_that_eventually_succeeds_is_not_dlqd(tmp_path: Path) -> None:
    broker = FileStreamBroker(str(tmp_path))

    subscription_id = uuid.uuid4()
    enqueue_delivery(
        broker,
        subscription_id=subscription_id,
        url="https://example.com/hook",
        secret="s3cr3t",
        event={"type": "deal.won"},
    )

    result = deliver_pending(
        broker,
        subscription_id=subscription_id,
        max_attempts=5,
        backoff_base=0.001,
        transport=_SucceedsOnThirdTry(),
        sleep_fn=lambda _seconds: None,
    )

    assert result.processed == 1
    assert result.dlq_count == 0
    assert broker.read_from(dlq_topic_for(subscription_id), offset=0) == []
