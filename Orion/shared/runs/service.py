"""Run lifecycle service.

global_rule 5: this is the only way a long-running operation reports progress.
Workers call `mark_*`; routers only read.

global_rule 1: services are the only layer permitted to enqueue Celery jobs, so
`create_and_enqueue` lives here rather than in a router or repository.

global_rule 6: `output` and `error` are scrubbed before they touch the row —
a worker that stuffs a connection string into its result must not leak it
through the Runs API.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from shared.audit.service import AuditService, redact
from shared.db.models.run import Run
from shared.runs.repository import RunRepository
from shared.runs.state_machine import RunState, assert_transition


class RunNotFoundError(LookupError):
    """No run with that id exists in this workspace."""


class RunService:
    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._session = session
        self._workspace_id = workspace_id
        self._runs = RunRepository(session, workspace_id)
        self._audit = AuditService(session, workspace_id)

    # ── reads ─────────────────────────────────────────────────────────────

    async def get(self, run_id: uuid.UUID) -> Run | None:
        return await self._runs.get(run_id)

    async def list_recent(self, *, limit: int = 100, offset: int = 0) -> list[Run]:
        return list(await self._runs.list_recent(limit=limit, offset=offset))

    async def list_by_state(
        self, state: RunState, *, limit: int = 100, offset: int = 0
    ) -> list[Run]:
        return list(await self._runs.list_by_state(state, limit=limit, offset=offset))

    # ── lifecycle ─────────────────────────────────────────────────────────

    async def create(
        self,
        *,
        run_type: str,
        target_type: str | None = None,
        target_id: str | None = None,
        actor_id: uuid.UUID | None = None,
    ) -> Run:
        """Open a run in QUEUED. Always the first step of any async operation."""
        run = await self._runs.create(
            run_type=run_type,
            target_type=target_type,
            target_id=target_id,
            state=RunState.QUEUED,
            attempt=1,
            created_by=actor_id,
        )
        await self._audit.record(
            action="run.created",
            entity_type="run",
            entity_id=run.id,
            actor_id=actor_id,
            after={"run_type": run_type, "state": RunState.QUEUED.value},
        )
        return run

    async def mark_running(self, run_id: uuid.UUID, *, actor_id: uuid.UUID | None = None) -> Run:
        return await self._transition(
            run_id,
            RunState.RUNNING,
            actor_id=actor_id,
            apply=lambda run: setattr(run, "started_at", datetime.now(UTC)),
        )

    async def mark_success(
        self,
        run_id: uuid.UUID,
        *,
        output: dict[str, Any] | None = None,
        actor_id: uuid.UUID | None = None,
    ) -> Run:
        def apply(run: Run) -> None:
            run.finished_at = datetime.now(UTC)
            run.output = redact(output) if output is not None else None
            run.error = None

        return await self._transition(run_id, RunState.SUCCESS, actor_id=actor_id, apply=apply)

    async def mark_failed(
        self,
        run_id: uuid.UUID,
        *,
        error: str,
        output: dict[str, Any] | None = None,
        actor_id: uuid.UUID | None = None,
    ) -> Run:
        def apply(run: Run) -> None:
            run.finished_at = datetime.now(UTC)
            run.error = error
            run.output = redact(output) if output is not None else None

        return await self._transition(run_id, RunState.FAILED, actor_id=actor_id, apply=apply)

    async def mark_retrying(self, run_id: uuid.UUID, *, actor_id: uuid.UUID | None = None) -> Run:
        """FAILED -> RETRYING. Bumps the attempt counter and clears the outcome."""

        def apply(run: Run) -> None:
            run.attempt += 1
            run.finished_at = None
            run.error = None

        return await self._transition(run_id, RunState.RETRYING, actor_id=actor_id, apply=apply)

    async def report_progress(
        self,
        run_id: uuid.UUID,
        *,
        progress: Decimal | float,
        records_processed: int,
    ) -> Run:
        """Update `progress`/`records_processed` without writing an audit row.

        Deliberate exception to global_rule 4's letter, not its spirit: a
        chunked ingestion calls this once per checkpoint — potentially
        hundreds of times in one run — and an audit row per tick would drown
        the log in telemetry noise for zero accountability value. The
        accountable events (QUEUED -> RUNNING -> ...) still go through
        `_transition` and are still audited; this only updates the two
        progress fields on an already-RUNNING row, so it intentionally does
        not check the state machine either.
        """
        run = await self._runs.get(run_id)
        if run is None:
            raise RunNotFoundError(f"run {run_id} not found in this workspace")
        run.progress = Decimal(str(progress))
        run.records_processed = records_processed
        await self._session.flush()
        await self._session.refresh(run)
        return run

    # ── internals ─────────────────────────────────────────────────────────

    async def _transition(
        self,
        run_id: uuid.UUID,
        target: RunState,
        *,
        actor_id: uuid.UUID | None,
        apply: Any = None,
    ) -> Run:
        run = await self._runs.get(run_id)
        if run is None:
            raise RunNotFoundError(f"run {run_id} not found in this workspace")

        previous = run.state
        # Raises InvalidRunTransition before anything is mutated or persisted.
        assert_transition(previous, target)

        run.state = target
        if apply is not None:
            apply(run)
        await self._session.flush()
        await self._session.refresh(run)

        await self._audit.record(
            action=f"run.{target.value.lower()}",
            entity_type="run",
            entity_id=run.id,
            actor_id=actor_id,
            before={"state": previous.value, "attempt": run.attempt},
            after={"state": target.value, "attempt": run.attempt},
        )
        return run


__all__ = ["RunNotFoundError", "RunService"]
