"""The message-broker interface CDC and the streaming consumer both depend
on, never a concrete broker — the same swappable-adapter shape as
`Connector`/`WarehouseAdapter`. Two implementations: `FileStreamBroker`
(real, durable, file-backed — no server, genuinely provable offline) and
`KafkaBroker` (the production target, needs a live Kafka cluster —
unverified here, same infra-gap status Postgres/ClickHouse have had since
Phase 1/6).
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any


class BrokerError(Exception):
    """A publish/consume/commit call failed at the broker level."""


@dataclass(frozen=True, slots=True)
class StreamMessage:
    topic: str
    offset: int
    key: str
    payload: dict[str, Any]


class StreamBroker(ABC):
    """Partition-free, single-log-per-topic semantics: enough to prove
    ordering, resumability, retry/DLQ, and backpressure without modelling
    Kafka's full partition/consumer-group-rebalance machinery — the
    acceptance criteria are about those four properties, not about
    reproducing Kafka's internals."""

    @abstractmethod
    def publish(self, topic: str, *, key: str, payload: dict[str, Any]) -> int:
        """Append a message, returning its offset within `topic`."""

    @abstractmethod
    def read_from(
        self, topic: str, *, offset: int, limit: int | None = None
    ) -> list[StreamMessage]:
        """Messages in `topic` at or after `offset`, in order, capped at
        `limit` when given. The cap is what lets a consumer bound its own
        in-flight memory to one batch regardless of total backlog size —
        see `workers.streaming_worker.pipeline`'s backpressure handling."""

    @abstractmethod
    def commit(self, topic: str, *, group: str, offset: int) -> None:
        """Record that `group` has processed everything up to and
        including `offset`. The next `committed_offset` call for this
        (topic, group) reflects it — durably, surviving a process
        restart, which is exactly what the "resume after restart" and
        "no duplicate, no missed records" acceptance criteria require."""

    @abstractmethod
    def committed_offset(self, topic: str, *, group: str) -> int:
        """The next offset `group` has not yet processed. `0` for a group
        that has never committed against this topic."""


__all__ = ["BrokerError", "StreamBroker", "StreamMessage"]
