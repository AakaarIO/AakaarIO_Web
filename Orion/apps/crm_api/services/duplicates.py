"""Duplicate checks for people records (QA round of 17 Dec 2026: ORN-11).

Adding a lead or contact whose email (any case) or phone (digits only)
already belongs to another lead or contact in the workspace is refused with
409 and the existing record, so the person can open it instead, or say
"add anyway" (`allow_duplicate=true`).
"""

from __future__ import annotations

import re
import uuid
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

#: Shorter numbers (extensions, typos) are too likely to collide by chance.
MIN_PHONE_DIGITS = 7


class DuplicateRecordError(Exception):
    """Mapped to 409 in shared/api.py, with the existing record in the body."""

    def __init__(
        self, *, kind: str, field: str, existing_id: uuid.UUID, existing_name: str
    ) -> None:
        self.kind = kind
        self.field = field
        self.existing_id = existing_id
        self.existing_name = existing_name
        what = "email" if field == "email" else "phone number"
        super().__init__(f"A {kind} with this {what} already exists: {existing_name}")

    def body(self) -> dict[str, Any]:
        return {
            "detail": str(self),
            "code": "duplicate",
            "kind": self.kind,
            "field": self.field,
            "existing_id": str(self.existing_id),
            "existing_name": self.existing_name,
        }


def phone_digits(phone: str | None) -> str | None:
    digits = re.sub(r"\D", "", phone or "")
    return digits if len(digits) >= MIN_PHONE_DIGITS else None


async def check_duplicate(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    model: Any,
    *,
    kind: str,
    email: str | None,
    phone: str | None,
    exclude_id: uuid.UUID | None = None,
) -> None:
    """Raise DuplicateRecordError if another `model` row has this email or phone."""
    checks: list[tuple[str, Any]] = []
    if email and email.strip():
        checks.append(("email", func.lower(func.trim(model.email)) == email.strip().lower()))
    digits = phone_digits(phone)
    if digits:
        checks.append(("phone", func.regexp_replace(model.phone, r"\D", "", "g") == digits))
    for field, condition in checks:
        query = select(model).where(model.workspace_id == workspace_id, condition)
        if exclude_id is not None:
            query = query.where(model.id != exclude_id)
        found = (await session.execute(query.limit(1))).scalars().first()
        if found is not None:
            name = f"{found.first_name} {found.last_name}".strip() or (found.email or "")
            raise DuplicateRecordError(
                kind=kind, field=field, existing_id=found.id, existing_name=name
            )


__all__ = ["MIN_PHONE_DIGITS", "DuplicateRecordError", "check_duplicate", "phone_digits"]
