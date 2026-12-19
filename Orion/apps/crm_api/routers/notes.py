"""Notes on contacts and companies.

    GET    /api/v1/notes?entity_type=contact|company|lead&entity_id=   newest first
    POST   /api/v1/notes                                          add one
    DELETE /api/v1/notes/{id}                                     its author, or an Admin

Reading needs the record's read permission; writing its write permission.
The record must exist in your workspace.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.company import Company
from apps.crm_api.models.contact import Contact
from apps.crm_api.models.lead import Lead
from apps.crm_api.models.record_note import RecordNote
from shared.audit.service import AuditService
from shared.auth_rbac import levels
from shared.auth_rbac.dependencies import get_current_principal
from shared.auth_rbac.service import Principal
from shared.db.models.user import User
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/notes", tags=["notes"])
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
Me = Annotated[Principal, Depends(get_current_principal)]

MODELS: dict[str, Any] = {"contact": Contact, "company": Company, "lead": Lead}
PERMISSION = {"contact": "contacts", "company": "companies", "lead": "leads"}


def _require(p: Principal, entity_type: str, action: str) -> None:
    code = f"{PERMISSION[entity_type]}:{action}"
    if code not in p.permissions:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can't do that here")


async def _record(db: AsyncSession, p: Principal, entity_type: str, entity_id: uuid.UUID) -> None:
    row = await db.get(MODELS[entity_type], entity_id)
    if row is None or row.workspace_id != p.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Record not found")


def _out(n: RecordNote, names: dict[Any, str], p: Principal) -> dict[str, Any]:
    return {
        "id": str(n.id),
        "body": n.body,
        "by": names.get(n.created_by, "Former member") if n.created_by else "",
        "at": n.created_at.isoformat(),
        "can_delete": n.created_by == p.user_id or p.level >= levels.ADMIN,
    }


async def _names(db: AsyncSession, p: Principal, ids: set[Any]) -> dict[Any, str]:
    ids = {i for i in ids if i}
    if not ids:
        return {}
    rows = await db.execute(
        select(User.id, User.full_name, User.email).where(
            User.workspace_id == p.workspace_id, User.id.in_(ids)
        )
    )
    return {r.id: r.full_name or r.email for r in rows}


EntityType = Annotated[str, Query(pattern="^(contact|company|lead)$")]


@router.get("")
async def list_notes(
    db: Db, p: Me, entity_type: EntityType, entity_id: uuid.UUID
) -> list[dict[str, Any]]:
    _require(p, entity_type, "read")
    await _record(db, p, entity_type, entity_id)
    rows = (
        (
            await db.execute(
                select(RecordNote)
                .where(
                    RecordNote.workspace_id == p.workspace_id,
                    RecordNote.entity_type == entity_type,
                    RecordNote.entity_id == entity_id,
                )
                .order_by(RecordNote.created_at.desc())
                .limit(200)
            )
        )
        .scalars()
        .all()
    )
    names = await _names(db, p, {n.created_by for n in rows})
    return [_out(n, names, p) for n in rows]


class NoteIn(BaseModel):
    entity_type: str = Field(pattern="^(contact|company|lead)$")
    entity_id: uuid.UUID
    body: str = Field(min_length=1, max_length=5000)

    @field_validator("body")
    @classmethod
    def _text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Write something first")
        return value


@router.post("", status_code=status.HTTP_201_CREATED)
async def add_note(payload: NoteIn, db: Db, p: Me) -> dict[str, Any]:
    _require(p, payload.entity_type, "write")
    await _record(db, p, payload.entity_type, payload.entity_id)
    now = datetime.now(UTC)  # its own moment, so newest-first is exact
    n = RecordNote(
        created_at=now,
        updated_at=now,
        workspace_id=p.workspace_id,
        created_by=p.user_id,
        entity_type=payload.entity_type,
        entity_id=payload.entity_id,
        body=payload.body,
    )
    db.add(n)
    await db.flush()
    await db.refresh(n)
    await AuditService(db, p.workspace_id).record(
        action=f"{payload.entity_type}.note_added",
        entity_type=payload.entity_type,
        entity_id=payload.entity_id,
        actor_id=p.user_id,
    )
    return _out(n, await _names(db, p, {p.user_id}), p)


@router.delete("/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_note(note_id: uuid.UUID, db: Db, p: Me) -> None:
    n = await db.get(RecordNote, note_id)
    if n is None or n.workspace_id != p.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Note not found")
    _require(p, n.entity_type, "read")
    if n.created_by != p.user_id and p.level < levels.ADMIN:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only whoever wrote it, or an Admin")
    await db.delete(n)


__all__ = ["router"]
