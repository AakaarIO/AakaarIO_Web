"""`compact_dataset_task` needs no database — only a real Delta table on
disk at the path its own layer/dataset_key/workspace_id resolve to — so it
is provable the same way every other pure-core module in this phase is.
`compact_all_task`'s cross-workspace enumeration needs Postgres and is
exercised only at the integration level (see PHASE_SUMMARY.md).
"""

from __future__ import annotations

import uuid
from pathlib import Path

import pytest

from apps.databelt_api.lakehouse.delta_writer import write_records
from apps.databelt_api.lakehouse.paths import bronze_path
from shared.config.settings import get_settings
from workers.optimize_worker.tasks import compact_dataset_task


@pytest.fixture(autouse=True)
def _lakehouse_base(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    get_settings.cache_clear()
    monkeypatch.setenv("ORION_CELERY_TASK_ALWAYS_EAGER", "true")
    monkeypatch.setenv("ORION_LAKEHOUSE_BASE_URI", str(tmp_path).replace("\\", "/"))
    yield
    get_settings.cache_clear()


def test_compacts_an_existing_table() -> None:
    workspace_id = uuid.uuid4()
    for i in range(10):
        write_records(bronze_path(workspace_id, "orders"), [{"id": i}])

    outcome = compact_dataset_task(
        workspace_id=str(workspace_id), dataset_key="orders", layer="bronze"
    )

    assert outcome["files_before"] == 10
    assert outcome["files_after"] < outcome["files_before"]
    assert outcome["data_unchanged"] is True


def test_skips_a_dataset_with_no_table_yet() -> None:
    outcome = compact_dataset_task(
        workspace_id=str(uuid.uuid4()), dataset_key="never-ingested", layer="bronze"
    )
    assert outcome == {"skipped": True, "reason": "table does not exist"}


def test_rejects_unknown_layer() -> None:
    with pytest.raises(ValueError, match="unknown layer"):
        compact_dataset_task(workspace_id=str(uuid.uuid4()), dataset_key="orders", layer="platinum")
