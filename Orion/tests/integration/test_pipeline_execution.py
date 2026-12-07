"""Pipeline execution end to end, in Celery eager mode (no live worker
process needed — same rationale as Phase 4's ingestion trigger test).

Acceptance: a quality FAIL policy stops the pipeline before the Warehouse
load step; a breaking schema change blocks the affected pipeline run and
the error is visible on the Run, not just in worker logs.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.models.data_source import ConnectorType
from apps.databelt_api.quality.engine import QualityPolicy, QualityRuleType
from apps.databelt_api.services.data_source import DataSourceService
from apps.databelt_api.services.pipeline import PipelineService
from shared.auth_rbac.permissions import sync_catalog
from shared.auth_rbac.repository import PermissionRepository, RoleRepository
from shared.auth_rbac.tokens import create_access_token
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.runs.state_machine import RunState

# These drive a Celery task, which opens its own DB session — see the
# `live_db` note in tests/conftest.py.
pytestmark = [pytest.mark.integration, pytest.mark.live_db]


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
async def full_access_user(session: AsyncSession, workspace: Workspace, user: User) -> User:
    codes = await sync_catalog(session)
    permission_repo = PermissionRepository(session)
    roles = RoleRepository(session, workspace.id)
    role = await roles.create(name="full-access", description="pipelines + sources + runs")
    for code in codes:
        resource, _, action = code.partition(":")
        if resource not in ("pipelines", "sources", "runs"):
            continue
        permission = await permission_repo.get_by_code(resource=resource, action=action)
        assert permission is not None
        await roles.grant_permission(role_id=role.id, permission_id=permission.id)
    await roles.assign_to_user(user_id=user.id, role_id=role.id)
    return user


@pytest.fixture
def full_access_token(full_access_user: User) -> str:
    return create_access_token(
        user_id=full_access_user.id, workspace_id=full_access_user.workspace_id
    )


@pytest.fixture
def csv_with_nulls(tmp_path: Path) -> Path:
    path = tmp_path / "customers.csv"
    path.write_text(
        "id,email\n1,a@x.com\n2,\n3,c@x.com\n",
        encoding="utf-8",  # row 2 has a missing email
    )
    return path


async def test_quality_fail_blocks_warehouse_load(
    csv_upload,
    session: AsyncSession,
    workspace: Workspace,
    belt_client: AsyncClient,
    full_access_token: str,
    csv_with_nulls: Path,
) -> None:
    source = await DataSourceService(session, workspace.id).create(
        name="Customers CSV",
        connector_type=ConnectorType.CSV,
        config={"file_path": csv_upload(workspace.id, csv_with_nulls)},
        credential=None,
        actor_id=None,
    )
    await session.commit()

    pipeline_service = PipelineService(session, workspace.id)
    pipeline = await pipeline_service.create(
        name="Customer load",
        description=None,
        nodes=[
            {"key": "extract", "node_type": "SOURCE", "config": {}},
            {
                "key": "quality",
                "node_type": "QUALITY_CHECK",
                "config": {"source_id": str(source.id)},
            },
            {"key": "load", "node_type": "WAREHOUSE_LOAD", "config": {}},
        ],
        edges=[
            {"from_key": "extract", "to_key": "quality"},
            {"from_key": "quality", "to_key": "load"},
        ],
        actor_id=None,
    )
    await session.commit()

    # Attach a FAIL-policy rule requiring the email column to be present.
    from apps.databelt_api.repositories.pipeline import DagNodeRepository
    from apps.databelt_api.repositories.quality_rule import QualityRuleRepository

    nodes = await DagNodeRepository(session, workspace.id).list_for_pipeline(pipeline.id)
    quality_node = next(n for n in nodes if n.key == "quality")
    await QualityRuleRepository(session, workspace.id).create(
        dag_node_id=quality_node.id,
        name="email required",
        rule_type=QualityRuleType.NULL,
        policy=QualityPolicy.FAIL,
        config={"column": "email"},
    )
    await session.commit()

    triggered = await belt_client.post(
        f"/api/v1/pipelines/{pipeline.id}/trigger", json={}, headers=_auth(full_access_token)
    )
    assert triggered.status_code == 202
    run_id = triggered.json()["id"]

    polled = await belt_client.get(f"/api/v1/runs/{run_id}", headers=_auth(full_access_token))
    body = polled.json()
    assert body["state"] == RunState.FAILED.value
    assert "quality" in body["output"]["failed"]
    assert "load" in body["output"]["skipped"]  # warehouse load never ran
    assert body["error"]  # visible on the Run, not just in worker logs


async def test_pipeline_with_no_quality_failure_succeeds_through_warehouse_load(
    csv_upload,
    session: AsyncSession,
    workspace: Workspace,
    belt_client: AsyncClient,
    full_access_token: str,
    tmp_path: Path,
) -> None:
    clean_csv = tmp_path / "clean.csv"
    clean_csv.write_text("id,email\n1,a@x.com\n2,b@x.com\n", encoding="utf-8")

    source = await DataSourceService(session, workspace.id).create(
        name="Clean customers",
        connector_type=ConnectorType.CSV,
        config={"file_path": csv_upload(workspace.id, clean_csv)},
        credential=None,
        actor_id=None,
    )
    await session.commit()

    pipeline_service = PipelineService(session, workspace.id)
    pipeline = await pipeline_service.create(
        name="Clean load",
        description=None,
        nodes=[
            {"key": "extract", "node_type": "SOURCE", "config": {}},
            {
                "key": "quality",
                "node_type": "QUALITY_CHECK",
                "config": {"source_id": str(source.id)},
            },
            # The load needs Gold data for its dataset key (an empty Gold is
            # now an error, BUG-011); it is put in place below. The point here
            # is that a *passing* quality gate leaves the downstream node runnable.
            {
                "key": "load",
                "node_type": "WAREHOUSE_LOAD",
                "config": {"dataset_key": "clean_customers"},
            },
        ],
        edges=[
            {"from_key": "extract", "to_key": "quality"},
            {"from_key": "quality", "to_key": "load"},
        ],
        actor_id=None,
    )
    await session.commit()

    from apps.databelt_api.repositories.pipeline import DagNodeRepository
    from apps.databelt_api.repositories.quality_rule import QualityRuleRepository

    nodes = await DagNodeRepository(session, workspace.id).list_for_pipeline(pipeline.id)
    quality_node = next(n for n in nodes if n.key == "quality")
    await QualityRuleRepository(session, workspace.id).create(
        dag_node_id=quality_node.id,
        name="email required",
        rule_type=QualityRuleType.NULL,
        policy=QualityPolicy.FAIL,
        config={"column": "email"},
    )
    await session.commit()

    from apps.databelt_api.lakehouse.delta_writer import write_records
    from apps.databelt_api.lakehouse.paths import gold_path

    write_records(gold_path(workspace.id, "clean_customers"), [{"id": 1, "email": "a@x.com"}])

    triggered = await belt_client.post(
        f"/api/v1/pipelines/{pipeline.id}/trigger", json={}, headers=_auth(full_access_token)
    )
    run_id = triggered.json()["id"]

    polled = await belt_client.get(f"/api/v1/runs/{run_id}", headers=_auth(full_access_token))
    body = polled.json()
    assert body["state"] == RunState.SUCCESS.value, body.get("error")
    assert set(body["output"]["executed"]) == {"extract", "quality", "load"}
    assert body["output"]["nodes"]["load"]["rows_loaded"] == 1
    assert body["output"]["skipped"] == []


async def test_pipeline_trigger_requires_permission(
    session: AsyncSession, workspace: Workspace, belt_client: AsyncClient, token: str
) -> None:
    pipeline = await PipelineService(session, workspace.id).create(
        name="No access pipeline",
        description=None,
        nodes=[{"key": "a", "node_type": "TRANSFORM", "config": {}}],
        edges=[],
        actor_id=None,
    )
    await session.commit()

    response = await belt_client.post(
        f"/api/v1/pipelines/{pipeline.id}/trigger", json={}, headers=_auth(token)
    )
    assert response.status_code == 403


# ── pipeline writes are Lakehouse tables (BUG-010, BUG-011, BUG-014, BUG-005) ──
async def _source_pipeline(
    session, workspace, csv_upload, tmp_path, *, dataset_key, extra=None, load=False
):
    csv_file = tmp_path / f"source_{abs(hash(dataset_key))}.csv"
    csv_file.write_text("id,email\n1,a@x.com\n2,b@x.com\n3,c@x.com\n", encoding="utf-8")
    source = await DataSourceService(session, workspace.id).create(
        name=f"Source {dataset_key}",
        connector_type=ConnectorType.CSV,
        config={"file_path": csv_upload(workspace.id, csv_file)},
        credential=None,
        actor_id=None,
    )
    await session.commit()
    nodes = [
        {
            "key": "extract",
            "node_type": "SOURCE",
            "config": {
                "source_id": str(source.id),
                "dataset_key": dataset_key,
                "land_bronze": True,
                **(extra or {}),
            },
        }
    ]
    edges = []
    if load:
        nodes.append(
            {"key": "load", "node_type": "WAREHOUSE_LOAD", "config": {"dataset_key": dataset_key}}
        )
        edges.append({"from_key": "extract", "to_key": "load"})
    pipeline = await PipelineService(session, workspace.id).create(
        name=f"Pipe {dataset_key}", description=None, nodes=nodes, edges=edges, actor_id=None
    )
    await session.commit()
    return pipeline


async def _run(belt_client, token, pipeline_id) -> dict:
    run_id = (
        await belt_client.post(
            f"/api/v1/pipelines/{pipeline_id}/trigger", json={}, headers=_auth(token)
        )
    ).json()["id"]
    return (await belt_client.get(f"/api/v1/runs/{run_id}", headers=_auth(token))).json()


async def _lakehouse(belt_client, token, name: str) -> list[dict]:
    tables = (await belt_client.get("/api/v1/lakehouse/tables", headers=_auth(token))).json()
    return [t for t in tables if t["name"] == name]


async def test_a_pipeline_write_shows_in_the_lakehouse_with_rows_and_commits(
    csv_upload, session, workspace, belt_client, full_access_token, tmp_path
) -> None:
    pipeline = await _source_pipeline(
        session, workspace, csv_upload, tmp_path, dataset_key="telco_pipe_test"
    )

    run = await _run(belt_client, full_access_token, pipeline.id)
    assert run["state"] == RunState.SUCCESS.value, run.get("error")
    assert run["records_processed"] == 3  # BUG-010: no longer 0
    assert run["output"]["nodes"]["extract"]["rows_read"] == 3

    [table] = await _lakehouse(belt_client, full_access_token, "telco_pipe_test")  # BUG-014
    assert (table["namespace"], table["layer"], table["row_count"]) == ("pipelines", "bronze", 3)

    again = await _run(belt_client, full_access_token, pipeline.id)  # append (the default)
    assert again["output"]["nodes"]["extract"]["table_rows"] == 6
    [table] = await _lakehouse(belt_client, full_access_token, "telco_pipe_test")
    assert table["row_count"] == 6
    detail = (
        await belt_client.get(
            f"/api/v1/lakehouse/tables/{table['id']}", headers=_auth(full_access_token)
        )
    ).json()
    commits = detail.get("commits", [])
    assert len(commits) == 2 and {c["run_id"] for c in commits} == {run["id"], again["id"]}


async def test_overwrite_mode_replaces_instead_of_adding(
    csv_upload, session, workspace, belt_client, full_access_token, tmp_path
) -> None:
    pipeline = await _source_pipeline(
        session,
        workspace,
        csv_upload,
        tmp_path,
        dataset_key="sales.orders",
        extra={"write_mode": "overwrite"},
    )
    for _ in range(3):
        run = await _run(belt_client, full_access_token, pipeline.id)
        assert run["state"] == RunState.SUCCESS.value, run.get("error")
    [table] = await _lakehouse(belt_client, full_access_token, "orders")
    assert (table["namespace"], table["row_count"]) == ("sales", 3)  # BUG-005: not 9


async def test_a_pipeline_fills_the_lakehouse_table_that_already_holds_its_dataset(
    csv_upload, session, workspace, belt_client, full_access_token, tmp_path
) -> None:
    from apps.databelt_api.lakehouse.delta_writer import read_records
    from apps.databelt_api.lakehouse.paths import layer_path
    from apps.databelt_api.models.data_platform import LakehouseTable

    uri = layer_path(workspace.id, "demo/customers", "bronze")  # where the Lakehouse page puts it
    session.add(
        LakehouseTable(
            workspace_id=workspace.id,
            namespace="demo",
            name="customers",
            layer="bronze",
            table_uri=uri,
        )
    )
    await session.commit()
    pipeline = await _source_pipeline(
        session, workspace, csv_upload, tmp_path, dataset_key="demo.customers"
    )

    run = await _run(belt_client, full_access_token, pipeline.id)
    assert run["state"] == RunState.SUCCESS.value, run.get("error")
    assert len(read_records(uri)) == 3
    assert (
        len(await _lakehouse(belt_client, full_access_token, "customers")) == 1
    )  # no duplicate table


async def test_a_load_with_no_gold_data_fails_clearly_instead_of_loading_nothing(
    csv_upload, session, workspace, belt_client, full_access_token, tmp_path
) -> None:
    pipeline = await _source_pipeline(
        session, workspace, csv_upload, tmp_path, dataset_key="bronze_only", load=True
    )
    run = await _run(belt_client, full_access_token, pipeline.id)
    assert run["state"] == RunState.FAILED.value  # BUG-011
    assert "no Gold data for 'bronze_only'" in run["error"]
    assert run["records_processed"] == 3  # the rows read before the failure still count


async def test_an_unusable_dataset_key_or_write_mode_is_a_clear_node_error(
    csv_upload, session, workspace, belt_client, full_access_token, tmp_path
) -> None:
    bad_key = await _source_pipeline(session, workspace, csv_upload, tmp_path, dataset_key="!!!")
    run = await _run(belt_client, full_access_token, bad_key.id)
    assert run["state"] == RunState.FAILED.value and "can't name a Lakehouse table" in run["error"]

    bad_mode = await _source_pipeline(
        session,
        workspace,
        csv_upload,
        tmp_path,
        dataset_key="ok_key",
        extra={"write_mode": "merge"},
    )
    run = await _run(belt_client, full_access_token, bad_mode.id)
    assert run["state"] == RunState.FAILED.value and "write mode" in run["error"]


async def test_a_quality_step_checks_every_row_and_says_when_it_checked_nothing(
    csv_upload, session, workspace, belt_client, full_access_token, tmp_path
) -> None:
    from apps.databelt_api.repositories.pipeline import DagNodeRepository
    from apps.databelt_api.repositories.quality_rule import QualityRuleRepository

    rows = [f"{i},{'' if i == 1400 else f'u{i}@x.com'}" for i in range(1, 1501)]
    big = tmp_path / "big.csv"
    big.write_text("id,email\n" + "\n".join(rows) + "\n", encoding="utf-8")
    source = await DataSourceService(session, workspace.id).create(
        name="Big",
        connector_type=ConnectorType.CSV,
        config={"file_path": csv_upload(workspace.id, big)},
        credential=None,
        actor_id=None,
    )
    await session.commit()
    pipeline = await PipelineService(session, workspace.id).create(
        name="Quality everywhere",
        description=None,
        nodes=[
            {
                "key": "quality",
                "node_type": "QUALITY_CHECK",
                "config": {"source_id": str(source.id)},
            }
        ],
        edges=[],
        actor_id=None,
    )
    await session.commit()

    unchecked = await _run(belt_client, full_access_token, pipeline.id)
    assert unchecked["state"] == RunState.SUCCESS.value
    assert unchecked["output"]["nodes"]["quality"] == {
        "type": "quality_check",
        "rules_evaluated": 0,
        "rows_checked": 0,
    }

    [node] = await DagNodeRepository(session, workspace.id).list_for_pipeline(pipeline.id)
    await QualityRuleRepository(session, workspace.id).create(
        dag_node_id=node.id,
        name="email required",
        rule_type=QualityRuleType.NULL,
        policy=QualityPolicy.QUARANTINE,
        config={"column": "email"},
    )
    await session.commit()

    checked = await _run(belt_client, full_access_token, pipeline.id)
    result = checked["output"]["nodes"]["quality"]
    assert (result["rows_checked"], result["quarantined"]) == (
        1500,
        1,
    )  # row 1,400 is past the first chunk


async def test_rerunning_an_unchanged_source_does_not_publish_a_new_schema_version(
    csv_upload, session, workspace, belt_client, full_access_token, tmp_path
) -> None:
    pipeline = await _source_pipeline(session, workspace, csv_upload, tmp_path, dataset_key="stable_schema")
    for _ in range(3):
        run = await _run(belt_client, full_access_token, pipeline.id)
        assert run["state"] == RunState.SUCCESS.value, run.get("error")
    schemas = (await belt_client.get("/api/v1/schemas", headers=_auth(full_access_token))).json()
    [entry] = [s for s in schemas if s["dataset_key"] == "stable_schema"]
    assert entry["latest_version"] == 1  # not 3 identical versions
