"""`compact_all_task`'s cross-workspace dataset enumeration — the one piece
of Storage & Optimize that needs Postgres (everything else is proven
offline in `tests/unit/test_lakehouse_optimize.py` and
`test_optimize_worker_task.py`)."""

from __future__ import annotations

from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.lakehouse.delta_writer import write_records
from apps.databelt_api.lakehouse.paths import bronze_path
from apps.databelt_api.services.schema_registry import SchemaRegistryService
from shared.config.settings import get_settings
from shared.db.models.workspace import Workspace

# These drive a Celery task, which opens its own DB session — see the
# `live_db` note in tests/conftest.py.
pytestmark = [pytest.mark.integration, pytest.mark.live_db]


async def test_compact_all_sweeps_every_registered_dataset(
    session: AsyncSession, workspace: Workspace, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    get_settings.cache_clear()
    monkeypatch.setenv("ORION_LAKEHOUSE_BASE_URI", str(tmp_path).replace("\\", "/"))
    get_settings.cache_clear()

    from apps.databelt_api.connectors.base import ColumnSchema

    await SchemaRegistryService(session, workspace.id).register_version(
        "orders", [ColumnSchema(name="id", data_type="integer")], actor_id=None
    )
    await session.commit()

    for i in range(12):
        write_records(bronze_path(workspace.id, "orders"), [{"id": i}])

    from workers.optimize_worker.tasks import compact_all_task

    outcome = compact_all_task()

    assert outcome["datasets_seen"] >= 1
    assert outcome["tables_compacted"] >= 1

    get_settings.cache_clear()
