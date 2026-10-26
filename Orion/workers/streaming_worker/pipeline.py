"""The streaming consumer: validate -> transform -> quality gate ->
destination write, with per-message retry, a DLQ after the retry budget is
exhausted, and batch-bounded fetching for backpressure.

Pure with respect to infrastructure: `consume_topic` takes a `StreamBroker`
(real, file-backed and offline-provable — see `shared.streaming
.file_broker`) and plain callables for each pipeline stage, so every
acceptance criterion in Phase 8's spec is provable directly against a real
broker with no Kafka, Postgres, or Redis involved — the same engine/task
split this project has used in every worker since Phase 4.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from shared.streaming.broker import StreamBroker, StreamMessage


class ValidationError(Exception):
    """A message failed the validation stage."""


class QualityGateError(Exception):
    """A message failed the quality-gate stage."""


@dataclass(frozen=True, slots=True)
class PipelineStages:
    validate: Callable[[dict[str, Any]], None]
    transform: Callable[[dict[str, Any]], dict[str, Any]]
    quality_gate: Callable[[dict[str, Any]], None]
    write: Callable[[dict[str, Any]], None]


def process_message(message: StreamMessage, stages: PipelineStages) -> None:
    """Runs all four stages for one message. Raises whatever the failing
    stage raised — `consume_topic` decides retry/DLQ from that, this
    function does not know about retries at all."""
    stages.validate(message.payload)
    transformed = stages.transform(message.payload)
    stages.quality_gate(transformed)
    stages.write(transformed)


@dataclass(frozen=True, slots=True)
class ConsumeResult:
    processed: int
    dlq_count: int
    committed_offset: int
    batches_read: int = field(default=0)
    max_batch_size_seen: int = field(default=0)


def _backoff_seconds(attempt: int, *, base: float) -> float:
    return float(base * (2 ** (attempt - 1)))


def consume_topic(
    broker: StreamBroker,
    *,
    topic: str,
    dlq_topic: str,
    group: str,
    stages: PipelineStages,
    max_attempts: int = 3,
    batch_size: int = 100,
    backoff_base: float = 0.0,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> ConsumeResult:
    """Fetches `topic` in `batch_size`-sized chunks starting from the last
    committed offset, so at most `batch_size` messages are ever held in
    memory at once regardless of how large the backlog is — the bounded-
    memory half of the backpressure acceptance criterion.

    A malformed message that keeps raising is retried up to
    `max_attempts` times (with exponential backoff via `sleep_fn` —
    injectable so tests can assert increasing delay without actually
    waiting), then published to `dlq_topic` and the loop moves on: one bad
    message never blocks the good messages behind it.
    """
    offset = broker.committed_offset(topic, group=group)
    processed = 0
    dlq_count = 0
    batches_read = 0
    max_batch_size_seen = 0

    while True:
        batch = broker.read_from(topic, offset=offset, limit=batch_size)
        if not batch:
            break
        batches_read += 1
        max_batch_size_seen = max(max_batch_size_seen, len(batch))

        for message in batch:
            attempt = 0
            while True:
                attempt += 1
                try:
                    process_message(message, stages)
                    processed += 1
                    break
                except Exception as exc:  # a stage's own exception type, whatever it is
                    if attempt >= max_attempts:
                        broker.publish(
                            dlq_topic,
                            key=message.key,
                            payload={
                                "original_topic": topic,
                                "original_offset": message.offset,
                                "payload": message.payload,
                                "error": str(exc),
                                "attempts": attempt,
                            },
                        )
                        dlq_count += 1
                        break
                    if backoff_base > 0:
                        sleep_fn(_backoff_seconds(attempt, base=backoff_base))
            offset = message.offset + 1
            broker.commit(topic, group=group, offset=offset)

        if len(batch) < batch_size:
            break

    return ConsumeResult(
        processed=processed,
        dlq_count=dlq_count,
        committed_offset=offset,
        batches_read=batches_read,
        max_batch_size_seen=max_batch_size_seen,
    )


__all__ = [
    "ConsumeResult",
    "PipelineStages",
    "QualityGateError",
    "ValidationError",
    "consume_topic",
    "process_message",
]
