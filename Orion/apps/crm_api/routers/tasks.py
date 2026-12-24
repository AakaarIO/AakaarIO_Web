"""Task routes. What each caller sees and may change: services/work.py."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.github import GithubCommit, GithubLink, GithubPull
from apps.crm_api.models.task import Task, TaskEvent, TaskStatus
from apps.crm_api.models.team import Team, TeamMember
from apps.crm_api.models.work_session import WorkSession
from apps.crm_api.schemas.common import PageResponse
from apps.crm_api.schemas.task import (
    GithubActivity,
    GithubIssue,
    PersonRef,
    Stage,
    TaskCreate,
    TaskEventRead,
    TaskRead,
    TaskUpdate,
)
from apps.crm_api.services import github_sync
from apps.crm_api.services.task import InvalidTaskError, NotAllowedError, TaskService
from apps.crm_api.services.work import Reach, reach_of, timeliness
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.models.user import User
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/tasks", tags=["tasks"])
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
Read = Annotated[Principal, Depends(require_permission("tasks", "read"))]
Write = Annotated[Principal, Depends(require_permission("tasks", "write"))]

_NOT_FOUND = HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")


def _refused(exc: Exception) -> HTTPException:
    code = 403 if isinstance(exc, NotAllowedError) else 422
    return HTTPException(status_code=code, detail=str(exc))


async def _names(db: AsyncSession, ids: set[uuid.UUID]) -> dict[uuid.UUID, str]:
    rows = await db.execute(select(User).where(User.id.in_(ids)))
    return {u.id: u.full_name or u.email for u in rows.scalars()}


async def to_read(db: AsyncSession, reach: Reach, tasks: list[Task]) -> list[TaskRead]:
    names = await _names(db, {t.assigned_to for t in tasks if t.assigned_to})
    team_ids = {t.team_id for t in tasks if t.team_id}
    team_names = (
        dict((await db.execute(select(Team.id, Team.name).where(Team.id.in_(team_ids)))).tuples().all())
        if team_ids else {}
    )
    found = await db.execute(
        select(GithubLink).where(GithubLink.task_id.in_([t.id for t in tasks]))
    )
    issues = {
        k.task_id: GithubIssue(
            repo=k.repo,
            number=k.issue_number,
            url=k.issue_url,
            state=k.issue_state,
            status=k.status,
            board=k.board_state,
            error=k.error,
        )
        for k in found.scalars()
    }
    activity = await _github_activity(db, [t.id for t in tasks])
    return [
        TaskRead.model_validate(t).model_copy(
            update={
                "assignee_name": names.get(t.assigned_to) if t.assigned_to else None,
                "team_name": team_names.get(t.team_id) if t.team_id else None,
                "timeliness": timeliness(t),
                "can_edit": reach.may_edit(t),
                "can_move": reach.may_move(t),
                "can_approve": reach.may_approve(t),
                "github": issues.get(t.id),
                "github_activity": activity.get(t.id, []),
            }
        )
        for t in tasks
    ]


async def _github_activity(
    db: AsyncSession, ids: list[uuid.UUID], each: int = 10
) -> dict[uuid.UUID, list[GithubActivity]]:
    """Commits and pull requests that name these tasks, newest first."""
    out: dict[uuid.UUID, list[GithubActivity]] = {}
    if not ids:
        return out
    pulls = await db.execute(
        select(GithubPull).where(GithubPull.task_id.in_(ids)).order_by(GithubPull.changed_at.desc())
    )
    for x in pulls.scalars():
        out.setdefault(x.task_id, []).append(  # type: ignore[arg-type]
            GithubActivity(
                kind="pull",
                repo=x.repo,
                ref=f"#{x.number}",
                title=x.title,
                url=x.url,
                state=x.state,
                at=x.changed_at,
            )
        )
    commits = await db.execute(
        select(GithubCommit)
        .where(GithubCommit.task_id.in_(ids))
        .order_by(GithubCommit.committed_at.desc().nulls_last())
        .limit(each * len(ids))
    )
    for c in commits.scalars():
        out.setdefault(c.task_id, []).append(  # type: ignore[arg-type]
            GithubActivity(
                kind="commit",
                repo=c.repo,
                ref=c.sha[:7],
                title=c.title,
                url=c.url,
                state=None,
                at=c.committed_at,
            )
        )
    return {k: v[:each] for k, v in out.items()}


def _send(service: TaskService, background: BackgroundTasks) -> None:
    """Tell GitHub once the response is out, by when the change is committed."""
    if service.to_github is not None:
        background.add_task(github_sync.send_soon, service.to_github)


@router.post("", response_model=TaskRead, status_code=status.HTTP_201_CREATED)
async def create_task(
    payload: TaskCreate, db: Db, principal: Write, background: BackgroundTasks
) -> TaskRead:
    if payload.github_repo_id is not None and not principal.has_permission("github", "report"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can't report issues to GitHub")
    reach = await reach_of(db, principal)
    service = TaskService(db, reach)
    try:
        task = await service.create(**payload.model_dump())
    except (InvalidTaskError, NotAllowedError) as exc:
        raise _refused(exc) from exc
    _send(service, background)
    return (await to_read(db, reach, [task]))[0]


@router.get("", response_model=PageResponse[TaskRead])
async def list_tasks(
    db: Db,
    principal: Read,
    status_: Annotated[TaskStatus | None, Query(alias="status")] = None,
    stage: Stage | None = None,
    assigned_to: uuid.UUID | None = None,
    session_id: uuid.UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PageResponse[TaskRead]:
    reach = await reach_of(db, principal)
    items, total = await TaskService(db, reach).list(
        status=status_,
        stage=stage,
        assigned_to=assigned_to,
        session_id=session_id,
        limit=limit,
        offset=offset,
    )
    return PageResponse(
        items=await to_read(db, reach, items), total=total, limit=limit, offset=offset
    )


@router.get("/assignable", response_model=list[PersonRef])
async def assignable_people(
    db: Db, principal: Read, session_id: uuid.UUID | None = None, team_id: uuid.UUID | None = None
) -> list[PersonRef]:
    """Who this caller may give work to, themselves first. With a session or a
    team, only the people in that team (a team's session decides)."""
    reach = await reach_of(db, principal)
    stmt = select(User).where(User.workspace_id == principal.workspace_id, User.is_active.is_(True))
    if reach.manages is not None:
        stmt = stmt.where(User.id.in_(reach.manages | {reach.me}))
    if session_id is not None:
        session = await db.get(WorkSession, session_id)
        if session is None or session.workspace_id != principal.workspace_id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Session not found")
        team_id = session.team_id or team_id
    if team_id is not None:
        team = await db.get(Team, team_id)
        if team is None or team.workspace_id != principal.workspace_id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Team not found")
        stmt = stmt.where(User.id.in_(select(TeamMember.user_id).where(TeamMember.team_id == team_id)))
    people = (await db.execute(stmt.order_by(User.full_name, User.email))).scalars()
    return sorted(
        (PersonRef(id=u.id, name=u.full_name or u.email) for u in people),
        key=lambda person: person.id != reach.me,
    )


@router.get("/{task_id}", response_model=TaskRead)
async def get_task(task_id: uuid.UUID, db: Db, principal: Read) -> TaskRead:
    reach = await reach_of(db, principal)
    task = await TaskService(db, reach).get(task_id)
    if task is None:
        raise _NOT_FOUND
    return (await to_read(db, reach, [task]))[0]


@router.get("/{task_id}/events", response_model=list[TaskEventRead])
async def task_history(task_id: uuid.UUID, db: Db, principal: Read) -> list[TaskEventRead]:
    if await TaskService(db, await reach_of(db, principal)).get(task_id) is None:
        raise _NOT_FOUND
    rows = list(
        (
            await db.execute(
                select(TaskEvent)
                .where(TaskEvent.task_id == task_id)
                .order_by(TaskEvent.created_at.desc(), TaskEvent.id)
                .limit(100)
            )
        ).scalars()
    )
    people: set[uuid.UUID] = {r.created_by for r in rows if r.created_by}
    sessions: set[uuid.UUID] = set()
    teams: set[uuid.UUID] = set()
    for r in rows:
        wanted = {"assigned_to": people, "session_id": sessions, "team_id": teams}.get(r.kind)
        if wanted is not None:
            wanted.update(uuid.UUID(v) for v in (r.before, r.after) if v)
    names = {str(k): v for k, v in (await _names(db, people)).items()}
    found = await db.execute(select(WorkSession).where(WorkSession.id.in_(sessions)))
    names.update({str(s.id): s.name for s in found.scalars()})
    if teams:
        found = await db.execute(select(Team.id, Team.name).where(Team.id.in_(teams)))
        names.update({str(i): n for i, n in found.tuples()})

    def show(row: TaskEvent, value: str | None) -> str | None:
        if value is None or row.kind not in ("assigned_to", "session_id", "team_id"):
            return value
        gone = {"assigned_to": "someone who left", "session_id": "a deleted session"}
        return names.get(value, gone.get(row.kind, "a deleted team"))

    return [
        TaskEventRead(
            id=r.id,
            kind=r.kind,
            before=show(r, r.before),
            after=show(r, r.after),
            by=names.get(str(r.created_by), "Former member") if r.created_by else "GitHub",
            at=r.created_at,
        )
        for r in rows
    ]


@router.patch("/{task_id}", response_model=TaskRead)
async def update_task(
    task_id: uuid.UUID,
    payload: TaskUpdate,
    db: Db,
    principal: Write,
    background: BackgroundTasks,
) -> TaskRead:
    reach = await reach_of(db, principal)
    service = TaskService(db, reach)
    try:
        task = await service.update(task_id, **payload.model_dump(exclude_unset=True))
    except (InvalidTaskError, NotAllowedError) as exc:
        raise _refused(exc) from exc
    if task is None:
        raise _NOT_FOUND
    _send(service, background)
    return (await to_read(db, reach, [task]))[0]


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT, response_model=None)
async def delete_task(task_id: uuid.UUID, db: Db, principal: Write) -> None:
    try:
        deleted = await TaskService(db, await reach_of(db, principal)).delete(task_id)
    except NotAllowedError as exc:
        raise _refused(exc) from exc
    if not deleted:
        raise _NOT_FOUND


@router.post("/{task_id}/complete", response_model=TaskRead)
async def complete_task(
    task_id: uuid.UUID, db: Db, principal: Write, background: BackgroundTasks
) -> TaskRead:
    """Finish a task: done if the caller may approve it, otherwise sent for review."""
    reach = await reach_of(db, principal)
    service = TaskService(db, reach)
    try:
        task = await service.update(task_id, stage="done")
    except NotAllowedError as exc:
        raise _refused(exc) from exc
    if task is None:
        raise _NOT_FOUND
    _send(service, background)
    return (await to_read(db, reach, [task]))[0]


__all__ = ["router", "to_read"]
