"""Queue-depth measurement — deliberately kept out of `consume_topic`'s own
hot loop, which reads bounded batches specifically to avoid holding a
whole topic in memory (see `workers.streaming_worker.pipeline`'s
docstring). `estimate_backlog` is a separate, occasional probe (called by
a monitoring task, not by the consumer itself) that's allowed to read more
since it isn't on the processing hot path.
"""

from __future__ import annotations

from shared.monitoring.metrics import QUEUE_DEPTH
from shared.streaming.broker import StreamBroker


def estimate_backlog(broker: StreamBroker, *, topic: str, group: str) -> int:
    offset = broker.committed_offset(topic, group=group)
    backlog = len(broker.read_from(topic, offset=offset))
    QUEUE_DEPTH.labels(topic=topic, group=group).set(backlog)
    return backlog


__all__ = ["estimate_backlog"]
