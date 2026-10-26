"""The Celery task boundary around `workers.ingestion_worker.engine.ingest`.

Thin by design: this module's only job is wiring `ingest()`'s
`on_checkpoint` callback to a checkpoint write, and driving the Run through
QUEUED -> RUNNING -> SUCCESS|FAILED. The resumable-streaming logic itself
lives in `engine.py` and is tested there without any of this Celery/DB
machinery — see that module's docstring.

Sync checkpoint writes, on purpose: `ingest()` calls `on_checkpoint`
synchronously, potentially hundreds of times per run, from inside this
(synchronous) Celery task. Going through the async `RunService`/SQLAlchemy
session for that would mean calling `asyncio.run()` from inside
`on_checkpoint` — which raises `RuntimeError: asyncio.run() cannot be called
from a running event loop`, since the task's own one-time setup/teardown
calls already run inside their own `asyncio.run()`. A plain psycopg (sync)
connection, opened once and reused for every checkpoint in the run, sidesteps
the nested-event-loop problem entirely and is the more natural fit for a
synchronous Celery worker's hot path regardless.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable
from dataclasses import dataclass
from decimal import Decimal

import psycopg

from apps.databelt_api.connectors.base import Connector
from shared.audit.service import redact
from shared.config.settings import get_settings
from shared.db.session import get_sessionmaker
from shared.queue.celery_app import celery_app
from shared.queue.task_runner import run_task_coroutine
from shared.runs.service import RunNotFoundError, RunService
from workers.ingestion_worker.engine import ingest, next_start_batch


def _sync_dsn() -> str:
    """The app's own DATABASE_URL uses the asyncpg driver; psycopg needs the
    plain `postgresql://` scheme instead — same host/creds, different driver
    prefix only."""
    return get_settings().database_url.replace("postgresql+asyncpg://", "postgresql://", 1)


@dataclass(frozen=True, slots=True)
class _RunSnapshot:
    """Just enough of a Run row to resume/checkpoint, fetched once up front
    so the hot checkpoint loop below never needs the async session."""

    start_batch: int
    already_processed: int


async def _prepare(
    *, workspace_id: uuid.UUID, run_id: uuid.UUID, source_id: uuid.UUID, chunk_size: int
) -> tuple[Connector, _RunSnapshot] | None:
    """One-time async setup: mark RUNNING, load the Run's resume position,
    decrypt the credential, and build the connector. Returns None if there
    is nothing to do (Run or DataSource vanished mid-flight)."""
    # Imported here, not at module level: pulls in boto3/psycopg-extras/
    # pyarrow, which a deployment of this worker with no ingestion traffic
    # yet has no reason to load at process start.
    from apps.databelt_api.services.data_source import DataSourceService

    session_factory = get_sessionmaker()
    async with session_factory() as session:
        runs = RunService(session, workspace_id)
        sources = DataSourceService(session, workspace_id)

        run = await runs.get(run_id)
        if run is None:
            return None

        connector = await sources.get_connector(source_id)
        if connector is None:
            await runs.mark_failed(run_id, error="data source not found")
            await session.commit()
            return None

        try:
            await runs.mark_running(run_id)
        except Exception:
            await session.rollback()
            raise

        snapshot = _RunSnapshot(
            start_batch=next_start_batch(run.records_processed, chunk_size),
            already_processed=run.records_processed,
        )
        await session.commit()
        return connector, snapshot


async def _finish(
    *, workspace_id: uuid.UUID, run_id: uuid.UUID, records_processed: int | None, error: str | None
) -> None:
    session_factory = get_sessionmaker()
    async with session_factory() as session:
        runs = RunService(session, workspace_id)
        try:
            if error is not None:
                await runs.mark_failed(run_id, error=error)
            else:
                await runs.mark_success(run_id, output={"records_processed": records_processed})
        except RunNotFoundError:
            pass  # Run was deleted mid-flight; nothing left to report to.
        await session.commit()


def _make_checkpoint_sink(
    *, connection: psycopg.Connection[tuple[object, ...]], run_id: uuid.UUID, chunk_size: int
) -> Callable[[int, int], None]:
    def on_checkpoint(records_processed: int, _batch_index: int) -> None:
        # A whole-percent estimate of how many chunks-worth have landed;
        # callers with a true row-count estimate can refine this later
        # without changing this checkpoint sink's contract.
        progress = Decimal(min(100, int(records_processed / max(1, chunk_size))))
        with connection.cursor() as cur:
            cur.execute(
                "UPDATE runs SET progress = %s, records_processed = %s, "
                "updated_at = now() WHERE id = %s",
                (progress, records_processed, str(run_id)),
            )
        connection.commit()

    return on_checkpoint


async def _run_ingestion(
    *, workspace_id: uuid.UUID, run_id: uuid.UUID, source_id: uuid.UUID, chunk_size: int
) -> None:
    prepared = await _prepare(
        workspace_id=workspace_id, run_id=run_id, source_id=source_id, chunk_size=chunk_size
    )
    if prepared is None:
        return
    connector, snapshot = prepared

    try:
        with psycopg.connect(_sync_dsn()) as connection:
            sink = _make_checkpoint_sink(
                connection=connection, run_id=run_id, chunk_size=chunk_size
            )
            result = ingest(
                connector,
                chunk_size=chunk_size,
                start_batch=snapshot.start_batch,
                initial_records_processed=snapshot.already_processed,
                on_checkpoint=sink,
            )
    except Exception as exc:
        # redact() as a defensive backstop — connector errors are already
        # scrubbed by the connector layer (global_rule 6), but a stdlib/
        # driver error from outside it (e.g. a disk-full OSError) is not.
        safe_message = redact({"message": str(exc)})["message"]
        await _finish(
            workspace_id=workspace_id, run_id=run_id, records_processed=None, error=safe_message
        )
        return

    await _finish(
        workspace_id=workspace_id,
        run_id=run_id,
        records_processed=result.records_processed,
        error=None,
    )


@celery_app.task(name="ingestion.run")
def run_ingestion_task(
    *, workspace_id: str, run_id: str, source_id: str, chunk_size: int = 1_000
) -> None:
    """Celery entrypoint. Arguments are strings (UUIDs), not `uuid.UUID`
    objects — Celery serialises task arguments as JSON, so accepting the
    JSON-native type here avoids a silent (de)serialisation round-trip
    surprise between `.delay(...)` and the task body."""
    run_task_coroutine(
        _run_ingestion(
            workspace_id=uuid.UUID(workspace_id),
            run_id=uuid.UUID(run_id),
            source_id=uuid.UUID(source_id),
            chunk_size=chunk_size,
        )
    )


__all__ = ["run_ingestion_task"]
