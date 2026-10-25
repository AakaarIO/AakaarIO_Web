"""Production `StreamBroker` over a live Kafka cluster, via `kafka-python`
(pure Python, no native `librdkafka` build step — chosen specifically so
this dependency installs the same way on every platform this project
targets). Every call needs a reachable broker — unverified in this
environment, same infra-gap status Postgres/ClickHouse have had since
Phase 1/6.

`kafka-python` is imported lazily inside `__init__`: a process that never
talks to Kafka (every unit test, every process besides the CDC producer
and streaming consumer) has no reason to import it.

Offset commits use Kafka's own consumer-group offset storage — `commit`
and `committed_offset` are thin wrappers over the standard Kafka consumer
group protocol, not a bespoke mechanism, so this adapter's guarantees are
Kafka's own.
"""

from __future__ import annotations

import json
from typing import TYPE_CHECKING, Any

from shared.streaming.broker import BrokerError, StreamBroker, StreamMessage

if TYPE_CHECKING:
    from kafka import KafkaConsumer, KafkaProducer


class KafkaBroker(StreamBroker):
    def __init__(self, *, bootstrap_servers: str) -> None:
        from kafka import KafkaProducer

        self._bootstrap_servers = bootstrap_servers
        self._producer: KafkaProducer = KafkaProducer(
            bootstrap_servers=bootstrap_servers,
            value_serializer=lambda v: json.dumps(v).encode("utf-8"),
            key_serializer=lambda k: k.encode("utf-8"),
        )

    def publish(self, topic: str, *, key: str, payload: dict[str, Any]) -> int:
        future = self._producer.send(topic, key=key, value=payload)
        record_metadata = future.get(timeout=10)
        return int(record_metadata.offset)

    def read_from(
        self, topic: str, *, offset: int, limit: int | None = None
    ) -> list[StreamMessage]:
        from kafka import KafkaConsumer, TopicPartition

        consumer: KafkaConsumer = KafkaConsumer(
            bootstrap_servers=self._bootstrap_servers,
            value_deserializer=lambda v: json.loads(v.decode("utf-8")),
            key_deserializer=lambda k: k.decode("utf-8") if k else "",
            enable_auto_commit=False,
            consumer_timeout_ms=5000,
        )
        try:
            partition = TopicPartition(topic, 0)
            consumer.assign([partition])
            consumer.seek(partition, offset)
            messages = []
            for record in consumer:
                messages.append(
                    StreamMessage(
                        topic=topic, offset=record.offset, key=record.key, payload=record.value
                    )
                )
                if limit is not None and len(messages) >= limit:
                    break
            return messages
        finally:
            consumer.close()

    def commit(self, topic: str, *, group: str, offset: int) -> None:
        from kafka import KafkaConsumer, TopicPartition
        from kafka.structs import OffsetAndMetadata

        consumer: KafkaConsumer = KafkaConsumer(
            bootstrap_servers=self._bootstrap_servers, group_id=group, enable_auto_commit=False
        )
        try:
            partition = TopicPartition(topic, 0)
            consumer.commit({partition: OffsetAndMetadata(offset, None, -1)})
        finally:
            consumer.close()

    def committed_offset(self, topic: str, *, group: str) -> int:
        from kafka import KafkaConsumer, TopicPartition

        consumer: KafkaConsumer = KafkaConsumer(
            bootstrap_servers=self._bootstrap_servers, group_id=group, enable_auto_commit=False
        )
        try:
            partition = TopicPartition(topic, 0)
            committed = consumer.committed(partition)
            return int(committed) if committed is not None else 0
        except Exception as exc:  # kafka-python raises its own exception hierarchy
            raise BrokerError(f"failed reading committed offset: {exc}") from exc
        finally:
            consumer.close()


__all__ = ["KafkaBroker"]
