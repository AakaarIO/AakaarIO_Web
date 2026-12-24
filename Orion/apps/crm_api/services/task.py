"""Task service. Finishing a task is the transition Phase 3's automation engine
hooks as the `task.completed` event.

`Reach` (services/work.py) says who may do what; every change that matters to
progress is kept in `task_events`.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.deal import Deal
from apps.crm_api.models.lead import Lead
from apps.crm_api.models.task import Task, TaskEvent, TaskStatus
from apps.crm_api.models.team import Team, TeamMember
from apps.crm_api.models.work_session import WorkSession
from apps.crm_api.repositories.task import TaskRepository
from apps.crm_api.services import github_sync, notices
from apps.crm_api.services.work import Reach
from shared.audit.service import AuditService
from shared.db.models.user import User
from shared.db.references import check_references

_REFS: dict[str, type] = {
    "assigned_to": User,
    "lead_id": Lead,
    "deal_id": Deal,
    "session_id": WorkSession,
    "team_id": Team,
}


class NotAllowedError(Exception):
    """The caller can see this task but not do that to it (user-safe message)."""


class InvalidTaskError(Exception):
    """The change doesn't make sense (user-safe message)."""


class TaskService:
    def __init__(self, session: AsyncSession, reach: Reach) -> None:
        self._session = session
        self._reach = reach
        self._repo = TaskRepository(session, reach.workspace_id)
        self._audit = AuditService(session, reach.workspace_id)
        #: A GitHub link to send once this is committed.
        self.to_github: uuid.UUID | None = None

    async def get(self, task_id: uuid.UUID, *, lock: bool = False) -> Task | None:
        """A task the caller can see; anything else reads as not there."""
        query = self._repo.scoped_select().where(Task.id == task_id, self._reach.visible())
        if lock:
            query = query.with_for_update().execution_options(populate_existing=True)
        return (await self._session.execute(query)).scalar_one_or_none()

    async def list(
        self,
        *,
        status: TaskStatus | None = None,
        stage: str | None = None,
        assigned_to: uuid.UUID | None = None,
        session_id: uuid.UUID | None = None,
        limit: int,
        offset: int,
    ) -> tuple[list[Task], int]:
        query = self._repo.scoped_select().where(self._reach.visible())
        for column, value in (
            (Task.status, status),
            (Task.stage, stage),
            (Task.assigned_to, assigned_to),
            (Task.session_id, session_id),
        ):
            if value is not None:
                query = query.where(column == value)
        total = (
            await self._session.execute(select(func.count()).select_from(query.subquery()))
        ).scalar_one()
        page = query.order_by(Task.created_at.desc(), Task.id).limit(limit).offset(offset)
        return list((await self._session.execute(page)).scalars()), total

    # ── checks ────────────────────────────────────────────────────────────
    async def _check(self, fields: dict[str, Any]) -> None:
        given = {k: v for k, v in fields.items() if v is not None}
        await check_references(self._session, self._reach.workspace_id, given, _REFS)
        if "assigned_to" in given:
            person = await self._session.get(User, given["assigned_to"])
            if person is None or not person.is_active:
                raise InvalidTaskError("That person isn't active in this workspace")
            if not self._reach.may_assign(person.id):
                raise NotAllowedError("You can only assign work to yourself or people you manage")
        if "session_id" in given:
            session = await self._session.get(WorkSession, given["session_id"])
            if session is None or session.closed_at is not None:
                raise InvalidTaskError("That session is closed")
            if self._reach.level < 2:
                raise NotAllowedError("A Team Lead or above plans work into a session")
            if not self._reach.everything and not (
                session.team_id in self._reach.teams or session.created_by == self._reach.me
            ):
                raise NotAllowedError("You can only plan work into your own teams' sessions")

    async def _settle_team(self, fields: dict[str, Any], task: Task | None = None) -> dict[str, Any]:
        """The team the work is for, and that its person is in that team.

        A team's session decides the team. Otherwise the one chosen; on a new task
        with none chosen, the assignee's team if they are in only one. Returns
        `fields`, with team_id set when it was worked out here."""

        def now(key: str) -> Any:
            return fields[key] if key in fields else getattr(task, key, None)

        session_id, person, team_id = now("session_id"), now("assigned_to"), now("team_id")
        from_session = False
        if session_id is not None:
            session = await self._session.get(WorkSession, session_id)
            if session is not None and session.team_id is not None:
                if fields.get("team_id") not in (None, session.team_id):
                    raise InvalidTaskError(f"This session is for the {await self._team_name(session.team_id)} team")
                team_id, from_session = session.team_id, True
        if team_id is None and task is None and person is not None:
            theirs = list((await self._session.execute(select(TeamMember.team_id).where(TeamMember.user_id == person))).scalars())
            if len(theirs) == 1:
                team_id = theirs[0]
        if team_id is not None and person is not None:
            member = await self._session.scalar(
                select(TeamMember.id).where(TeamMember.team_id == team_id, TeamMember.user_id == person)
            )
            if member is None:
                name = await self._team_name(team_id)
                raise InvalidTaskError(
                    f"Only people in the {name} team can be given work in this session"
                    if from_session else f"Only people in the {name} team can be given its work"
                )
        if team_id != now("team_id"):
            fields = {**fields, "team_id": team_id}
        return fields

    async def _team_name(self, team_id: uuid.UUID) -> str:
        team = await self._session.get(Team, team_id)
        return team.name if team else "chosen"

    def _event(self, task: Task, kind: str, before: Any = None, after: Any = None) -> None:
        self._session.add(
            TaskEvent(
                workspace_id=self._reach.workspace_id,
                created_by=self._reach.me,
                task_id=task.id,
                kind=kind,
                before=None if before is None else str(before)[:200],
                after=None if after is None else str(after)[:200],
            )
        )

    # ── changes ───────────────────────────────────────────────────────────
    async def create(self, *, github_repo_id: int | None = None, **fields: Any) -> Task:
        await self._check(fields)
        fields = await self._settle_team(fields)
        if fields.get("session_id"):
            fields["session_added_at"] = datetime.now(UTC)
        task = await self._repo.create(created_by=self._reach.me, **fields)
        self._event(task, "created")
        await self._audit.record(
            action="task.created",
            entity_type="task",
            entity_id=task.id,
            actor_id=self._reach.me,
            after={"title": task.title},
        )
        await notices.task_changed(self._session, task, actor=self._reach.me, created=True)
        if github_repo_id is not None:
            link = await github_sync.link_task(self._session, task, github_repo_id, self._reach.me)
            if link is None:
                raise InvalidTaskError("That repository isn't open for reporting")
            self.to_github = link.id
        return task

    async def update(self, task_id: uuid.UUID, **fields: Any) -> Task | None:
        task = await self.get(task_id, lock=True)
        if task is None:
            return None
        stage, was = fields.pop("stage", None), task.stage
        if fields and not self._reach.may_edit(task):
            raise NotAllowedError("You can move this task along, but not change its details")
        changed = {k: v for k, v in fields.items() if getattr(task, k) != v}
        await self._check(changed)
        if {"assigned_to", "session_id", "team_id"} & set(changed):
            changed = await self._settle_team(changed, task)
        old_assignee = task.assigned_to
        for key, value in changed.items():
            if key in ("due_date", "assigned_to", "session_id", "size", "team_id"):
                self._event(task, key, getattr(task, key), value)
            setattr(task, key, value)
        if "session_id" in changed:
            task.session_added_at = datetime.now(UTC) if task.session_id else None
        if changed:
            await self._audit.record(
                action="task.updated",
                entity_type="task",
                entity_id=task_id,
                actor_id=self._reach.me,
                after={"title": task.title, "changed": sorted(changed)},
            )
        if stage is not None:
            await self._move(task, stage)
        await notices.task_changed(
            self._session,
            task,
            actor=self._reach.me,
            changed=set(changed),
            old_assignee=old_assignee,
            stage_from=was,
        )
        text = bool({"title", "description", "priority"} & set(changed))
        if task.stage != was or text:
            self.to_github = await github_sync.task_changed(self._session, task, text=text)
        await self._session.flush()
        await self._session.refresh(task)
        return task

    async def _move(self, task: Task, stage: str) -> None:
        if not self._reach.may_move(task):
            raise NotAllowedError(
                "Only the person doing this task, or whoever manages them, can move it"
            )
        approver = self._reach.may_approve(task)
        if stage == "done" and not approver:
            stage = "review"  # finished, waiting for someone to approve it
        if task.stage == "done" and stage != "done" and not approver:
            raise NotAllowedError("This task was approved. Ask whoever manages it to reopen it")
        if stage == task.stage:
            return
        before = task.stage
        now = datetime.now(UTC)
        if stage in ("review", "done"):
            task.submitted_at = task.submitted_at or now
        elif before in ("review", "done") and task.assigned_to != self._reach.me:
            task.sent_back += 1
        if stage == "done":
            task.completed_at = now
        task.stage = stage
        self._event(task, "stage", before, stage)
        await self._audit.record(
            action="task.completed" if stage == "done" else "task.moved",
            entity_type="task",
            entity_id=task.id,
            actor_id=self._reach.me,
            before={"stage": before},
            after={"title": task.title, "stage": stage},
        )

    async def delete(self, task_id: uuid.UUID) -> bool:
        task = await self.get(task_id, lock=True)
        if task is None:
            return False
        # Deleting finished work would rewrite someone's record.
        if not self._reach.may_edit(task) or (task.stage == "done" and self._reach.level < 4):
            raise NotAllowedError("You can't delete this task")
        await self._audit.record(
            action="task.deleted",
            entity_type="task",
            entity_id=task_id,
            actor_id=self._reach.me,
            before={"title": task.title, "stage": task.stage},
        )
        await self._session.delete(task)
        await self._session.flush()
        return True


__all__ = ["InvalidTaskError", "NotAllowedError", "TaskService"]
