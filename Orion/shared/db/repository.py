"""Repository base classes.

global_rule 1: repositories contain no business logic — they read and write
rows, nothing else.

global_rule 2: `WorkspaceScopedRepository` applies the `workspace_id` filter
itself, on every read and every write. There is deliberately no "unscoped"
escape hatch and no per-call `workspace_id` argument: a caller cannot forget to
pass it, and cannot pass the wrong one, because the only place it is ever
supplied is the constructor. `create()` overwrites any caller-supplied
`workspace_id` with the repository's own for the same reason.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from typing import Any, Generic, TypeVar, cast

from sqlalchemy import Select, delete, func, select
from sqlalchemy.engine import CursorResult
from sqlalchemy.ext.asyncio import AsyncSession

from shared.db.base import Base

ModelT = TypeVar("ModelT", bound=Base)


class BaseRepository(Generic[ModelT]):
    """Unscoped repository — for global tables only (e.g. the permission catalog).

    Subclassing this for a tenant-owned table would bypass global_rule 2, so
    keep the surface here minimal and prefer `WorkspaceScopedRepository`.
    """

    model: type[ModelT]

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get(self, entity_id: uuid.UUID) -> ModelT | None:
        return await self._session.get(self.model, entity_id)

    async def list(self, *, limit: int = 100, offset: int = 0) -> Sequence[ModelT]:
        result = await self._session.execute(select(self.model).limit(limit).offset(offset))
        return result.scalars().all()

    async def add(self, entity: ModelT) -> ModelT:
        self._session.add(entity)
        await self._session.flush()
        await self._session.refresh(entity)
        return entity


class WorkspaceScopedRepository(Generic[ModelT]):
    """Repository for tenant-owned tables. Every query is workspace-filtered."""

    model: type[ModelT]

    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._session = session
        self._workspace_id = workspace_id

    @property
    def workspace_id(self) -> uuid.UUID:
        return self._workspace_id

    # ── query construction ────────────────────────────────────────────────

    def scoped_select(self) -> Select[tuple[ModelT]]:
        """A SELECT already narrowed to this repository's workspace.

        Subclasses that need custom queries must start from here rather than
        building a bare `select(self.model)`.
        """
        return select(self.model).where(
            self.model.workspace_id == self._workspace_id  # type: ignore[attr-defined]
        )

    # ── reads ─────────────────────────────────────────────────────────────

    async def get(self, entity_id: uuid.UUID) -> ModelT | None:
        """Fetch by id **within this workspace**.

        Note this is not `session.get()`: an identity-map lookup would happily
        return a row belonging to another tenant.
        """
        result = await self._session.execute(
            self.scoped_select().where(self.model.id == entity_id)  # type: ignore[attr-defined]
        )
        return result.scalars().first()

    async def list(self, *, limit: int = 100, offset: int = 0) -> Sequence[ModelT]:
        result = await self._session.execute(self.scoped_select().limit(limit).offset(offset))
        return result.scalars().all()

    async def count(self) -> int:
        result = await self._session.execute(
            select(func.count())
            .select_from(self.model)
            .where(self.model.workspace_id == self._workspace_id)  # type: ignore[attr-defined]
        )
        return int(result.scalar_one())

    # ── writes ────────────────────────────────────────────────────────────

    async def create(self, **values: Any) -> ModelT:
        """Insert a row, forcing it into this repository's workspace."""
        values["workspace_id"] = self._workspace_id
        entity = self.model(**values)
        self._session.add(entity)
        await self._session.flush()
        await self._session.refresh(entity)
        return entity

    async def update(self, entity_id: uuid.UUID, **values: Any) -> ModelT | None:
        """Patch a row, but only if it belongs to this workspace.

        `workspace_id` is stripped from the payload — rows cannot be moved
        between tenants through the ordinary update path.
        """
        entity = await self.get(entity_id)
        if entity is None:
            return None
        values.pop("workspace_id", None)
        for key, value in values.items():
            setattr(entity, key, value)
        await self._session.flush()
        await self._session.refresh(entity)
        return entity

    async def delete(self, entity_id: uuid.UUID) -> bool:
        """Delete by id within this workspace. Returns whether a row went."""
        # execute() is typed as Result[Any]; a DML statement always yields a
        # CursorResult, which is where rowcount lives.
        result = cast(
            "CursorResult[Any]",
            await self._session.execute(
                delete(self.model).where(
                    self.model.id == entity_id,  # type: ignore[attr-defined]
                    self.model.workspace_id == self._workspace_id,  # type: ignore[attr-defined]
                )
            ),
        )
        return bool(result.rowcount)


__all__ = ["BaseRepository", "WorkspaceScopedRepository"]
