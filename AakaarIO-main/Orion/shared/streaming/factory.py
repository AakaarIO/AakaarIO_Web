"""Picks the broker: `KafkaBroker` when a live cluster is configured
(`ORION_KAFKA_BOOTSTRAP_SERVERS`), `FileStreamBroker` against a local
directory otherwise — the same "no infra configured -> fall back to the
engine that still proves real behaviour" shape as
`apps.databelt_api.warehouse.factory.build_adapter`.
"""

from __future__ import annotations

from shared.config.settings import get_settings
from shared.streaming.broker import StreamBroker


def build_broker() -> StreamBroker:
    settings = get_settings()
    if settings.kafka_bootstrap_servers:
        from shared.streaming.kafka_broker import KafkaBroker

        return KafkaBroker(bootstrap_servers=settings.kafka_bootstrap_servers)

    from shared.streaming.file_broker import FileStreamBroker

    return FileStreamBroker(settings.streaming_base_uri)


__all__ = ["build_broker"]
