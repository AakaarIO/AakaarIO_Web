"""Repository workspace enforcement (global_rule 2).

Acceptance: a repository scoped to workspace A can neither read nor mutate
workspace B's rows, and cannot be tricked into writing outside its own scope.
This is the rule most likely to be silently broken by a future entity, so it
is tested at the base-class level rather than per endpoint.
"""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from shared.db.models.workspace import Workspace
from shared.runs.repository import RunRepository
from shared.runs.state_machine import RunState

pytestmark = pytest.mark.integration


async def _make_run(session: AsyncSession, workspace: Workspace, run_type: str) -> uuid.UUID:
    repo = RunRepository(session, workspace.id)
    run = await repo.create(run_type=run_type, state=RunState.QUEUED)
    return run.id


async def test_get_cannot_reach_another_workspaces_row(
    session: AsyncSession, workspace: Workspace, other_workspace: Workspace
) -> None:
    foreign_id = await _make_run(session, other_workspace, "ingestion")

    ours = RunRepository(session, workspace.id)
    assert await ours.get(foreign_id) is None


async def test_list_returns_only_own_workspace(
    session: AsyncSession, workspace: Workspace, other_workspace: Workspace
) -> None:
    await _make_run(session, workspace, "mine-a")
    await _make_run(session, workspace, "mine-b")
    await _make_run(session, other_workspace, "theirs")

    ours = RunRepository(session, workspace.id)
    listed = await ours.list()

    assert {run.run_type for run in listed} == {"mine-a", "mine-b"}
    assert all(run.workspace_id == workspace.id for run in listed)


async def test_count_is_workspace_scoped(
    session: AsyncSession, workspace: Workspace, other_workspace: Workspace
) -> None:
    await _make_run(session, workspace, "mine")
    await _make_run(session, other_workspace, "theirs-1")
    await _make_run(session, other_workspace, "theirs-2")

    assert await RunRepository(session, workspace.id).count() == 1
    assert await RunRepository(session, other_workspace.id).count() == 2


async def test_create_forces_its_own_workspace_id(
    session: AsyncSession, workspace: Workspace, other_workspace: Workspace
) -> None:
    """A caller cannot plant a row in another tenant by passing workspace_id."""
    repo = RunRepository(session, workspace.id)
    run = await repo.create(
        run_type="attempted-escape",
        state=RunState.QUEUED,
        workspace_id=other_workspace.id,  # must be ignored
    )
    assert run.workspace_id == workspace.id


async def test_update_cannot_touch_another_workspaces_row(
    session: AsyncSession, workspace: Workspace, other_workspace: Workspace
) -> None:
    foreign_id = await _make_run(session, other_workspace, "theirs")

    ours = RunRepository(session, workspace.id)
    assert await ours.update(foreign_id, run_type="hijacked") is None

    # ...and the row is genuinely untouched.
    theirs = RunRepository(session, other_workspace.id)
    survivor = await theirs.get(foreign_id)
    assert survivor is not None
    assert survivor.run_type == "theirs"


async def test_update_cannot_move_a_row_between_workspaces(
    session: AsyncSession, workspace: Workspace, other_workspace: Workspace
) -> None:
    run_id = await _make_run(session, workspace, "stays-put")

    repo = RunRepository(session, workspace.id)
    updated = await repo.update(run_id, workspace_id=other_workspace.id, run_type="renamed")

    assert updated is not None
    assert updated.workspace_id == workspace.id  # the move was stripped
    assert updated.run_type == "renamed"  # the legitimate field still applied


async def test_delete_cannot_reach_another_workspaces_row(
    session: AsyncSession, workspace: Workspace, other_workspace: Workspace
) -> None:
    foreign_id = await _make_run(session, other_workspace, "theirs")

    ours = RunRepository(session, workspace.id)
    assert await ours.delete(foreign_id) is False

    theirs = RunRepository(session, other_workspace.id)
    assert await theirs.get(foreign_id) is not None


async def test_delete_removes_own_row(session: AsyncSession, workspace: Workspace) -> None:
    run_id = await _make_run(session, workspace, "doomed")
    repo = RunRepository(session, workspace.id)

    assert await repo.delete(run_id) is True
    assert await repo.get(run_id) is None


async def test_scoped_select_is_the_only_query_entry_point(
    session: AsyncSession, workspace: Workspace, other_workspace: Workspace
) -> None:
    """Custom repository queries built on `scoped_select()` inherit the filter."""
    await _make_run(session, workspace, "ingestion")
    await _make_run(session, other_workspace, "ingestion")

    ours = RunRepository(session, workspace.id)
    by_state = await ours.list_by_state(RunState.QUEUED)

    assert len(by_state) == 1
    assert by_state[0].workspace_id == workspace.id
