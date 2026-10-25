"""RunService lifecycle and its audit trail (global_rules 4, 5, 6).

Acceptance: runs are created QUEUED, only legal transitions persist, every
transition writes an audit row, and secrets in worker output never land on the
row or in the trail.
"""

from __future__ import annotations

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from shared.audit.service import REDACTED
from shared.db.models.audit import AuditLog
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.runs.service import RunNotFoundError, RunService
from shared.runs.state_machine import InvalidRunTransitionError, RunState

pytestmark = pytest.mark.integration


async def _audit_actions(session: AsyncSession, workspace: Workspace) -> list[str]:
    result = await session.execute(
        select(AuditLog.action)
        .where(AuditLog.workspace_id == workspace.id)
        .order_by(AuditLog.created_at)
    )
    return list(result.scalars().all())


async def test_new_run_starts_queued(session: AsyncSession, workspace: Workspace) -> None:
    run = await RunService(session, workspace.id).create(run_type="ingestion")

    assert run.state is RunState.QUEUED
    assert run.attempt == 1
    assert run.started_at is None
    assert run.finished_at is None


async def test_happy_path_queued_running_success(
    session: AsyncSession, workspace: Workspace
) -> None:
    service = RunService(session, workspace.id)
    run = await service.create(run_type="pipeline")

    running = await service.mark_running(run.id)
    assert running.state is RunState.RUNNING
    assert running.started_at is not None

    done = await service.mark_success(run.id, output={"rows": 12_400_000})
    assert done.state is RunState.SUCCESS
    assert done.finished_at is not None
    assert done.output == {"rows": 12_400_000}
    assert done.error is None


async def test_retry_cycle_increments_attempt(session: AsyncSession, workspace: Workspace) -> None:
    service = RunService(session, workspace.id)
    run = await service.create(run_type="ingestion")

    await service.mark_running(run.id)
    failed = await service.mark_failed(run.id, error="connection reset")
    assert failed.state is RunState.FAILED
    assert failed.error == "connection reset"
    assert failed.attempt == 1

    retrying = await service.mark_retrying(run.id)
    assert retrying.state is RunState.RETRYING
    assert retrying.attempt == 2
    assert retrying.error is None  # previous failure cleared

    rerunning = await service.mark_running(run.id)
    assert rerunning.state is RunState.RUNNING


async def test_illegal_transition_is_refused_and_not_persisted(
    session: AsyncSession, workspace: Workspace
) -> None:
    service = RunService(session, workspace.id)
    run = await service.create(run_type="quality")

    # QUEUED -> SUCCESS skips RUNNING and must be refused.
    with pytest.raises(InvalidRunTransitionError):
        await service.mark_success(run.id)

    unchanged = await service.get(run.id)
    assert unchanged is not None
    assert unchanged.state is RunState.QUEUED
    assert unchanged.finished_at is None


async def test_terminal_success_cannot_be_moved(
    session: AsyncSession, workspace: Workspace
) -> None:
    service = RunService(session, workspace.id)
    run = await service.create(run_type="pipeline")
    await service.mark_running(run.id)
    await service.mark_success(run.id)

    for attempt in (service.mark_running, service.mark_retrying):
        with pytest.raises(InvalidRunTransitionError):
            await attempt(run.id)


async def test_run_from_another_workspace_is_not_found(
    session: AsyncSession, workspace: Workspace, other_workspace: Workspace
) -> None:
    theirs = await RunService(session, other_workspace.id).create(run_type="ingestion")

    with pytest.raises(RunNotFoundError):
        await RunService(session, workspace.id).mark_running(theirs.id)


async def test_every_transition_writes_an_audit_row(
    session: AsyncSession, workspace: Workspace, user: User
) -> None:
    """global_rule 4: state-changing service calls are all audited."""
    service = RunService(session, workspace.id)
    run = await service.create(run_type="ingestion", actor_id=user.id)
    await service.mark_running(run.id, actor_id=user.id)
    await service.mark_failed(run.id, error="boom", actor_id=user.id)
    await service.mark_retrying(run.id, actor_id=user.id)

    actions = await _audit_actions(session, workspace)
    assert "run.created" in actions
    assert "run.running" in actions
    assert "run.failed" in actions
    assert "run.retrying" in actions


async def test_audit_row_captures_before_and_after_state(
    session: AsyncSession, workspace: Workspace
) -> None:
    service = RunService(session, workspace.id)
    run = await service.create(run_type="ingestion")
    await service.mark_running(run.id)

    result = await session.execute(
        select(AuditLog).where(
            AuditLog.workspace_id == workspace.id,
            AuditLog.action == "run.running",
        )
    )
    entry = result.scalars().one()
    assert entry.before is not None and entry.before["state"] == RunState.QUEUED.value
    assert entry.after is not None and entry.after["state"] == RunState.RUNNING.value
    assert entry.entity_type == "run"
    assert entry.entity_id == run.id


async def test_secrets_in_run_output_never_persist(
    session: AsyncSession, workspace: Workspace
) -> None:
    """global_rule 6: a worker that leaks a credential into its result must
    not have it surface through the Runs API or the audit trail."""
    service = RunService(session, workspace.id)
    run = await service.create(run_type="ingestion")
    await service.mark_running(run.id)

    leaked = "postgres://admin:hunter2@prod-db:5432/main"
    done = await service.mark_success(
        run.id,
        output={"rows": 10, "connection_string": leaked, "nested": {"api_key": "ak_live_1"}},
    )

    assert done.output is not None
    assert done.output["connection_string"] == REDACTED
    assert done.output["nested"]["api_key"] == REDACTED
    assert done.output["rows"] == 10
    assert leaked not in repr(done.output)

    # ...and nothing leaked sideways into the audit trail either.
    result = await session.execute(select(AuditLog).where(AuditLog.workspace_id == workspace.id))
    assert all(leaked not in repr(row.after) for row in result.scalars().all())
