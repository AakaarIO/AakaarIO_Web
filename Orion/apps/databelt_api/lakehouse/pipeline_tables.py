"""Tables a pipeline writes are Lakehouse tables too (BUG-014).

Before this, a pipeline wrote Delta files under its dataset key and nothing
else: the Lakehouse and Storage pages, which list `LakehouseTable` records,
never showed them, while every run added rows. Now a pipeline write either
goes into the Lakehouse table that already holds that dataset (so a pipeline
and the Lakehouse page fill the same table), or registers one, and each
write is recorded as a commit with its rows, version and run.

Naming: a dataset key "ns.name" maps to namespace "ns" and table "name"; a
plain key ("telco_pipe_test") goes under the "pipelines" namespace.
"""

from __future__ import annotations

import re
import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from apps.databelt_api.lakehouse import tables
from apps.databelt_api.lakehouse.paths import layer_path
from apps.databelt_api.models.data_platform import LakehouseCommit, LakehouseTable
from apps.databelt_api.models.schema_registry import SchemaRegistryEntry
from apps.databelt_api.services import lineage

DEFAULT_NAMESPACE = "pipelines"


class PipelineTableError(ValueError):
    """The dataset key can't name a Lakehouse table."""


def split_key(dataset_key: str) -> tuple[str, str]:
    """'demo.telco' -> ('demo', 'telco'); 'telco_pipe_test' -> ('pipelines', 'telco_pipe_test').

    Table and namespace names are lowercase identifiers (tables.IDENT), so the
    key is lowercased and any other character becomes '_'."""
    key = dataset_key.strip().lower()
    namespace, _, name = key.rpartition(".") if "." in key else (DEFAULT_NAMESPACE, "", key)
    clean = [re.sub(r"[^a-z0-9_]", "_", part).strip("_") for part in (namespace, name)]
    for part in clean:
        if not tables.IDENT.fullmatch(part):
            raise PipelineTableError(
                f"dataset key '{dataset_key}' can't name a Lakehouse table — "
                "use letters, digits and '_', starting with a letter (e.g. sales.orders)"
            )
    return clean[0], clean[1]


async def table_for(
    session: AsyncSession, workspace_id: uuid.UUID, dataset_key: str, layer: str
) -> LakehouseTable | None:
    namespace, name = split_key(dataset_key)
    return (
        await session.execute(
            select(LakehouseTable).where(
                LakehouseTable.workspace_id == workspace_id,
                LakehouseTable.namespace == namespace,
                LakehouseTable.name == name,
                LakehouseTable.layer == layer,
            )
        )
    ).scalar_one_or_none()


async def location(
    session: AsyncSession, workspace_id: uuid.UUID, dataset_key: str, layer: str
) -> str:
    """Where this dataset's `layer` lives: the existing table's files if there
    is one, else the pipeline's own path for the key."""
    existing = await table_for(session, workspace_id, dataset_key, layer)
    return existing.table_uri if existing else layer_path(workspace_id, dataset_key, layer)


async def record_write(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    *,
    dataset_key: str,
    layer: str,
    uri: str,
    rows: int,
    run_id: uuid.UUID,
    actor_id: uuid.UUID | None,
) -> LakehouseTable:
    """Register the table (first write) and record this write as a commit."""
    table = await table_for(session, workspace_id, dataset_key, layer)
    if table is None:
        namespace, name = split_key(dataset_key)
        schema = (
            await session.execute(
                select(SchemaRegistryEntry).where(
                    SchemaRegistryEntry.workspace_id == workspace_id,
                    SchemaRegistryEntry.dataset_key == dataset_key,
                )
            )
        ).scalar_one_or_none()
        table = LakehouseTable(
            workspace_id=workspace_id,
            created_by=actor_id,
            namespace=namespace,
            name=name,
            layer=layer,
            table_uri=uri,
            schema_registry_id=schema.id if schema else None,
            description=f"Written by a pipeline (dataset key {dataset_key})",
        )
        session.add(table)
        try:
            async with session.begin_nested():
                await session.flush()
        except IntegrityError:  # another run registered it first
            table = await table_for(session, workspace_id, dataset_key, layer)
            if table is None:
                raise
        else:
            if schema is not None:
                await lineage.record(
                    session,
                    workspace_id,
                    src=("schema", str(schema.id), schema.dataset_key),
                    dst=("lakehouse_table", str(table.id), f"{namespace}.{name} · {layer}"),
                    relation="governs",
                    actor_id=actor_id,
                    run_id=run_id,
                )

    state = await run_in_threadpool(tables.describe, table.table_uri)
    table.row_count, table.table_version = state["row_count"], state["version"]
    table.last_commit_at = datetime.now(UTC)
    key = f"pipeline-run:{run_id}"
    already = (
        await session.execute(
            select(LakehouseCommit).where(
                LakehouseCommit.table_id == table.id, LakehouseCommit.idempotency_key == key
            )
        )
    ).scalar_one_or_none()
    if already is None:  # a retried run doesn't record its write twice
        session.add(
            LakehouseCommit(
                workspace_id=workspace_id,
                created_by=actor_id,
                table_id=table.id,
                idempotency_key=key,
                run_id=run_id,
                operation="ingest",
                rows_written=rows,
                table_version=state["version"],
            )
        )
    await session.flush()
    return table


__all__ = [
    "DEFAULT_NAMESPACE",
    "PipelineTableError",
    "location",
    "record_write",
    "split_key",
    "table_for",
]
