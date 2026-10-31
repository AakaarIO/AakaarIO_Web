"""The DB-backed half of Phase 8's CDC producer: `CdcProducerService.poll`
against a real Postgres table. The pure diff algorithm itself is proven
infra-free in `tests/unit/test_cdc_diff.py`; this proves the real `SELECT
* FROM <table>` + checkpoint-persistence wiring around it, needing
Postgres — unverified here, same as every other integration test.

Also demonstrates the acceptance criterion's literal claim end to end: an
INSERT/UPDATE/DELETE on a real source table produces a change event on the
broker well within the stated SLA, and the consumer pipeline delivers it
to the destination — chaining Phase 8's producer and consumer through a
real (if file-backed) broker.
"""

from __future__ import annotations

import time
import uuid
from pathlib import Path

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.services.cdc import CdcProducerService
from shared.db.models.workspace import Workspace
from shared.streaming.file_broker import FileStreamBroker
from workers.streaming_worker.pipeline import PipelineStages, consume_topic

pytestmark = pytest.mark.integration


@pytest.fixture(autouse=True)
async def _cdc_test_table(session: AsyncSession) -> None:
    await session.execute(
        text(
            "CREATE TABLE IF NOT EXISTS cdc_test_customers "
            "(id INTEGER PRIMARY KEY, email TEXT NOT NULL)"
        )
    )
    await session.flush()


async def test_insert_update_delete_are_captured_and_reflected_within_sla(
    session: AsyncSession, workspace: Workspace, tmp_path: Path
) -> None:
    broker = FileStreamBroker(str(tmp_path))
    # `CdcCheckpoint` is a `WorkspaceEntity` with a real FK to `workspaces`,
    # so a real workspace row (the `workspace` fixture) is needed here.
    producer = CdcProducerService(session, workspace.id, broker=broker)

    # First poll: table is empty, nothing to capture.
    first_count = await producer.poll("cdc_test_customers", key_column="id")
    assert first_count == 0

    start = time.monotonic()
    await session.execute(text("INSERT INTO cdc_test_customers (id, email) VALUES (1, 'a@x.com')"))
    await session.flush()

    insert_count = await producer.poll("cdc_test_customers", key_column="id")
    assert insert_count == 1

    messages = broker.read_from("cdc.cdc_test_customers", offset=0)
    assert len(messages) == 1
    assert messages[0].payload["op"] == "INSERT"
    assert messages[0].payload["after"]["email"] == "a@x.com"

    # Consume it through to a destination — proving the "reflected within
    # SLA" half end to end.
    written: list[dict[str, object]] = []
    stages = PipelineStages(
        validate=lambda p: None,
        transform=lambda p: p,
        quality_gate=lambda p: None,
        write=written.append,
    )
    consume_topic(
        broker,
        topic="cdc.cdc_test_customers",
        dlq_topic="cdc.cdc_test_customers.dlq",
        group="test-consumer",
        stages=stages,
    )
    elapsed = time.monotonic() - start
    assert len(written) == 1
    assert elapsed < 5.0

    # Update.
    await session.execute(text("UPDATE cdc_test_customers SET email = 'b@x.com' WHERE id = 1"))
    await session.flush()
    update_count = await producer.poll("cdc_test_customers", key_column="id")
    assert update_count == 1
    assert broker.read_from("cdc.cdc_test_customers", offset=1)[0].payload["op"] == "UPDATE"

    # Delete.
    await session.execute(text("DELETE FROM cdc_test_customers WHERE id = 1"))
    await session.flush()
    delete_count = await producer.poll("cdc_test_customers", key_column="id")
    assert delete_count == 1
    assert broker.read_from("cdc.cdc_test_customers", offset=2)[0].payload["op"] == "DELETE"


async def test_poll_rejects_an_invalid_table_name(session: AsyncSession, tmp_path: Path) -> None:
    from apps.databelt_api.services.cdc import CdcError

    broker = FileStreamBroker(str(tmp_path))
    producer = CdcProducerService(session, uuid.uuid4(), broker=broker)
    with pytest.raises(CdcError):
        await producer.poll("customers; DROP TABLE customers", key_column="id")
