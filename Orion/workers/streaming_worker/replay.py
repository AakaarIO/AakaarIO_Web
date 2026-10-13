"""Reprocessing DLQ messages after a fix — the deliverable Phase 8 names
explicitly. Reuses the broker's own offset-commit mechanism for the DLQ
topic itself (`group="replay"`), so replaying is itself resumable and
never reprocesses the same DLQ entry twice, the same durability guarantee
`consume_topic` gives the primary topics.
"""

from __future__ import annotations

from dataclasses import dataclass

from shared.streaming.broker import StreamBroker


@dataclass(frozen=True, slots=True)
class ReplayResult:
    replayed: int
    committed_offset: int


def replay_dlq(broker: StreamBroker, *, dlq_topic: str, original_topic: str) -> ReplayResult:
    """Re-publishes every not-yet-replayed DLQ message's original payload
    back onto `original_topic`, where the ordinary consumer will pick it
    up on its next run. Does not delete anything from the DLQ topic —
    that log is an append-only audit trail of what failed and why; only
    the "replay" consumer group's own offset advances."""
    offset = broker.committed_offset(dlq_topic, group="replay")
    messages = broker.read_from(dlq_topic, offset=offset)

    replayed = 0
    for message in messages:
        original_payload = message.payload.get("payload", message.payload)
        broker.publish(original_topic, key=message.key, payload=original_payload)
        replayed += 1
        offset = message.offset + 1
        broker.commit(dlq_topic, group="replay", offset=offset)

    return ReplayResult(replayed=replayed, committed_offset=offset)


__all__ = ["ReplayResult", "replay_dlq"]
