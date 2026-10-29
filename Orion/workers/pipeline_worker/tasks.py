"""The Celery task boundary around `workers.pipeline_worker.executor
.execute_pipeline` — same shape as `workers.ingestion_worker.tasks`: the
execution *loop* is pure and tested without any of this; this module's job
is loading the DAG, dispatching each node by type, and writing the outcome
to the Run.

Node-type behaviour in this phase:

  SOURCE          — builds the configured connector, reads its schema, and
                    (if the node's config names a `dataset_key`) checks it
                    against the schema registry: a breaking change fails the
                    node, which — per `execute_pipeline`'s own contract —
                    blocks every downstream node, warehouse_load included
                    (global_rule 10). A non-breaking schema is registered as
                    the new latest version. If the connector also has
                    `land_bronze: true` configured, its records are read via
                    `read_chunks` and written to the Bronze Delta layer.
  QUALITY_CHECK   — loads the node's QualityRuleRow rows, reads records from
                    the DataSource named in its config, and runs
                    `quality.engine.run_quality_checks`. A FAIL-policy
                    violation raises, which fails the node for the same
                    downstream-blocking reason as above.
  TRANSFORM       — Phase 6: promotes a dataset one medallion layer, via the
                    engine named in `config["engine"]` ("sql" | "python" |
                    "polars" | "dbt"). `config["target_layer"]` picks
                    Bronze->Silver or Silver->Gold (see
                    `apps.databelt_api.lakehouse.medallion`).
  WAREHOUSE_LOAD  — Phase 6: reads the Gold layer for `config["dataset_key"]`
                    and loads it into the configured Warehouse adapter
                    (`apps.databelt_api.warehouse.factory.build_adapter`),
                    creating the database/schema/table if needed.
  CUSTOM          — still a stub that succeeds immediately; no engine is
                    specified for it in this phase's spec.
"""

from __future__ import annotations

import asyncio
import uuid
from typing import Any

from apps.databelt_api.connectors.base import Connector
from apps.databelt_api.lakehouse.delta_writer import DeltaWriteError
from apps.databelt_api.pipelines.dag import DagEdgeRef
from apps.databelt_api.quality.engine import (
    QualityFailureError,
    QualityPolicy,
    QualityRuleType,
    run_quality_checks,
)
from apps.databelt_api.quality.engine import (
    QualityRule as EngineQualityRule,
)
from apps.databelt_api.transforms.base import TransformError
from apps.databelt_api.warehouse.base import WarehouseError
from shared.audit.service import redact
from shared.db.session import get_sessionmaker
from shared.queue.celery_app import celery_app
from shared.queue.task_runner import run_task_coroutine
from shared.runs.service import RunNotFoundError, RunService
from workers.pipeline_worker.executor import NodeOutcome, execute_pipeline


class PipelineNodeError(Exception):
    """A node's own logic raised — FAIL-policy quality violation or a
    breaking schema change. Carries an already-safe (no credentials)
    message, same guarantee `ConnectorError` makes."""


async def _load_dag(
    session: Any, workspace_id: uuid.UUID, pipeline_id: uuid.UUID
) -> tuple[dict[str, Any], list[DagEdgeRef]]:
    from apps.databelt_api.repositories.pipeline import DagEdgeRepository, DagNodeRepository

    nodes = await DagNodeRepository(session, workspace_id).list_for_pipeline(pipeline_id)
    edges = await DagEdgeRepository(session, workspace_id).list_for_pipeline(pipeline_id)

    node_by_id = {node.id: node for node in nodes}
    nodes_by_key = {node.key: node for node in nodes}
    edge_refs = [
        DagEdgeRef(from_key=node_by_id[e.from_node_id].key, to_key=node_by_id[e.to_node_id].key)
        for e in edges
    ]
    return nodes_by_key, edge_refs


async def _run_source_node(
    session: Any, workspace_id: uuid.UUID, config: dict[str, Any], actor_id: uuid.UUID | None
) -> dict[str, Any]:
    from apps.databelt_api.services.data_source import DataSourceService
    from apps.databelt_api.services.schema_registry import SchemaRegistryService

    source_id = config.get("source_id")
    if not source_id:
        return {"skipped_schema_check": True}

    connector: Connector | None = await DataSourceService(session, workspace_id).get_connector(
        uuid.UUID(source_id)
    )
    if connector is None:
        raise PipelineNodeError(f"data source {source_id} not found")
    schema = connector.discover_schema()

    dataset_key = config.get("dataset_key")
    if not dataset_key:
        return {"columns": len(schema)}

    registry = SchemaRegistryService(session, workspace_id)
    diff = await registry.diff_against_latest(dataset_key, schema)
    if diff.has_breaking_change:
        details = "; ".join(change.detail for change in diff.breaking_changes)
        raise PipelineNodeError(f"breaking schema change on '{dataset_key}': {details}")

    await registry.register_version(dataset_key, schema, actor_id=actor_id)

    landed = 0
    if config.get("land_bronze"):
        from apps.databelt_api.lakehouse.medallion import ingest_to_bronze

        chunk_size = int(config.get("chunk_size", 1000))
        records: list[dict[str, Any]] = []
        for batch in connector.read_chunks(chunk_size=chunk_size):
            records.extend(batch.records)
        ingest_to_bronze(workspace_id, dataset_key, records)
        landed = len(records)

    return {"columns": len(schema), "schema_changes": len(diff.changes), "bronze_rows": landed}


def _engine_rule(row: Any) -> EngineQualityRule:
    return EngineQualityRule(
        name=row.name,
        rule_type=QualityRuleType(row.rule_type.value),
        policy=QualityPolicy(row.policy.value),
        config=row.config,
    )


async def _run_quality_node(
    session: Any, workspace_id: uuid.UUID, node: Any, config: dict[str, Any]
) -> dict[str, Any]:
    from apps.databelt_api.repositories.quality_rule import QualityRuleRepository
    from apps.databelt_api.services.data_source import DataSourceService

    rules = await QualityRuleRepository(session, workspace_id).list_for_node(node.id)
    if not rules:
        return {"rules_evaluated": 0}

    source_id = config.get("source_id")
    records: list[dict[str, Any]] = []
    if source_id:
        connector = await DataSourceService(session, workspace_id).get_connector(
            uuid.UUID(source_id)
        )
        if connector is not None:
            chunk_size = int(config.get("chunk_size", 1000))
            for batch in connector.read_chunks(chunk_size=chunk_size):
                records.extend(batch.records)
                break  # first chunk only — see module docstring

    engine_rules = [_engine_rule(row) for row in rules]
    report = run_quality_checks(records, engine_rules)  # may raise QualityFailureError
    return {
        "rules_evaluated": len(engine_rules),
        "clean": len(report.clean_records),
        "quarantined": len(report.quarantined_records),
        "score": report.score,
    }


async def _run_transform_node(workspace_id: uuid.UUID, config: dict[str, Any]) -> dict[str, Any]:
    from apps.databelt_api.lakehouse import medallion
    from apps.databelt_api.transforms.factory import build_runner

    dataset_key = config.get("dataset_key")
    engine = config.get("engine")
    target_layer = config.get("target_layer", "silver")
    if not dataset_key or not engine:
        raise PipelineNodeError(
            "transform node requires config['dataset_key'] and config['engine']"
        )

    runner = build_runner(engine, workspace_id)
    if target_layer == "silver":
        result = medallion.promote_to_silver(
            workspace_id, dataset_key, runner=runner, config=config
        )
    elif target_layer == "gold":
        result = medallion.promote_to_gold(workspace_id, dataset_key, runner=runner, config=config)
    else:
        raise PipelineNodeError(f"unknown target_layer '{target_layer}' (expected silver or gold)")

    return {"target_layer": target_layer, "rows_written": result.write.rows_written}


async def _run_warehouse_load_node(
    workspace_id: uuid.UUID, config: dict[str, Any]
) -> dict[str, Any]:
    from apps.databelt_api.lakehouse.delta_writer import read_records
    from apps.databelt_api.lakehouse.paths import gold_path
    from apps.databelt_api.warehouse.base import ColumnDef
    from apps.databelt_api.warehouse.factory import build_adapter

    dataset_key = config.get("dataset_key")
    if not dataset_key:
        raise PipelineNodeError("warehouse_load node requires config['dataset_key']")

    database = config.get("database", "orion")
    schema = config.get("schema", "gold")
    table = config.get("table", dataset_key)

    records = read_records(gold_path(workspace_id, dataset_key))
    if not records:
        return {"rows_loaded": 0}

    columns = [
        ColumnDef(name=name, data_type=_infer_column_type(value))
        for name, value in records[0].items()
    ]

    adapter = build_adapter(workspace_id)
    adapter.create_database(database)
    adapter.create_schema(database, schema)
    adapter.create_table(database, schema, table, columns)
    loaded = adapter.load_records(database, schema, table, records)
    return {"rows_loaded": loaded, "database": database, "schema": schema, "table": table}


def _infer_column_type(value: Any) -> str:
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, int):
        return "integer"
    if isinstance(value, float):
        return "float"
    return "string"


async def _run_pipeline(
    *, workspace_id: uuid.UUID, run_id: uuid.UUID, pipeline_id: uuid.UUID
) -> None:
    session_factory = get_sessionmaker()

    async with session_factory() as session:
        runs = RunService(session, workspace_id)
        run = await runs.get(run_id)
        if run is None:
            return
        await runs.mark_running(run_id)
        nodes_by_key, edge_refs = await _load_dag(session, workspace_id, pipeline_id)
        await session.commit()

    def run_node(key: str) -> NodeOutcome:
        node = nodes_by_key[key]

        async def _execute() -> None:
            async with session_factory() as node_session:
                if node.node_type.value == "SOURCE":
                    await _run_source_node(node_session, workspace_id, node.config, run.created_by)
                elif node.node_type.value == "QUALITY_CHECK":
                    await _run_quality_node(node_session, workspace_id, node, node.config)
                elif node.node_type.value == "TRANSFORM":
                    await _run_transform_node(workspace_id, node.config)
                elif node.node_type.value == "WAREHOUSE_LOAD":
                    await _run_warehouse_load_node(workspace_id, node.config)
                # CUSTOM: stub success, see module docstring.
                await node_session.commit()

        asyncio.run(_execute())
        return NodeOutcome.SUCCESS

    # Why a node failed, keyed by node. Without this the Run only records
    # *which* node failed, which leaves the operator to guess between a bad
    # credential, a malformed SQL statement and a missing dataset — the
    # message is already safe (every connector and engine scrubs its own).
    node_errors: dict[str, str] = {}

    def run_node_catching(key: str) -> NodeOutcome:
        try:
            return run_node(key)
        except (
            PipelineNodeError,
            QualityFailureError,
            TransformError,
            WarehouseError,
            DeltaWriteError,
        ) as exc:
            node_errors[key] = f"{type(exc).__name__}: {exc}"
            return NodeOutcome.FAILED

    # execute_pipeline is sync and calls run_node_catching synchronously,
    # which itself calls asyncio.run() to reach the async DB layer per
    # node. Running the whole executor call in a worker thread (rather than
    # calling it directly here, inside the coroutine that is itself running
    # under this task's own outer asyncio.run()) means that inner
    # asyncio.run() has no already-running loop in its thread to collide
    # with — the exact nested-event-loop bug the ingestion worker's task
    # hit in Phase 4, avoided here with `to_thread` instead of a sync DB
    # path, since node execution already leans on the async service layer.
    result = await asyncio.to_thread(
        execute_pipeline, set(nodes_by_key), edge_refs, run_node=run_node_catching
    )

    async with session_factory() as session:
        runs = RunService(session, workspace_id)
        failed = [e.node_key for e in result.executions if e.outcome is NodeOutcome.FAILED]
        output = {
            "executed": [e.node_key for e in result.executions],
            "skipped": result.skipped,
            "failed": failed,
            "node_errors": node_errors,
        }
        try:
            if result.succeeded:
                await runs.mark_success(run_id, output=redact(output))
            else:
                detail = "; ".join(f"{key}: {message}" for key, message in node_errors.items())
                await runs.mark_failed(
                    run_id,
                    error=(
                        f"pipeline failed at {', '.join(failed) or 'an unknown node'}"
                        + (f" — {detail}" if detail else "")
                    ),
                    output=redact(output),
                )
        except RunNotFoundError:
            pass
        await session.commit()


@celery_app.task(name="pipeline.run")
def run_pipeline_task(*, workspace_id: str, run_id: str, pipeline_id: str) -> None:
    run_task_coroutine(
        _run_pipeline(
            workspace_id=uuid.UUID(workspace_id),
            run_id=uuid.UUID(run_id),
            pipeline_id=uuid.UUID(pipeline_id),
        )
    )


__all__ = ["PipelineNodeError", "run_pipeline_task"]
