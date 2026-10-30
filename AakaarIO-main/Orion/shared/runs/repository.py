"""Run persistence. No transition rules here — those live in the service."""

from __future__ import annotations

from collections.abc import Sequence

from shared.db.models.run import Run
from shared.db.repository import WorkspaceScopedRepository
from shared.runs.state_machine import RunState


class RunRepository(WorkspaceScopedRepository[Run]):
    model = Run

    async def list_by_state(
        self,
        state: RunState,
        *,
        limit: int = 100,
        offset: int = 0,
    ) -> Sequence[Run]:
        result = await self._session.execute(
            self.scoped_select()
            .where(Run.state == state)
            .order_by(Run.created_at.desc())
            .limit(limit)
            .offset(offset)
        )
        return result.scalars().all()

    async def list_recent(self, *, limit: int = 100, offset: int = 0) -> Sequence[Run]:
        result = await self._session.execute(
            self.scoped_select().order_by(Run.created_at.desc()).limit(limit).offset(offset)
        )
        return result.scalars().all()


__all__ = ["RunRepository"]
