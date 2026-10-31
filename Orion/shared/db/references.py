"""Cross-workspace reference checks (security review F15).

A create or update that names another row by id — a deal's stage, contact or
company, a task's lead or deal, a lead's owner — must name a row in the
caller's own workspace. The database's foreign keys only prove the row exists
*somewhere*, so without this a tenant could attach its records to another
tenant's rows (and read their names back through joins).
"""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession


class ForeignReferenceError(LookupError):
    """A referenced id is not a row of this workspace. Mapped to 422 in shared/api.py."""

    def __init__(self, field: str) -> None:
        self.field = field
        super().__init__(f"{field} does not exist in this workspace")


async def check_references(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    fields: dict[str, Any],
    models: dict[str, type],
) -> None:
    """Raise ForeignReferenceError for the first `fields` entry, named in `models`,
    whose id isn't a row of that model in `workspace_id`. None values are skipped."""
    for name, model in models.items():
        value = fields.get(name)
        if value is None:
            continue
        found = await session.scalar(
            select(model.id).where(model.id == value, model.workspace_id == workspace_id)  # type: ignore[attr-defined]
        )
        if found is None:
            raise ForeignReferenceError(name)


__all__ = ["ForeignReferenceError", "check_references"]
