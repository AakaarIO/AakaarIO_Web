"""Secure Vault.

    GET    /api/v1/vault/status                how to unlock it
    POST   /api/v1/vault/unlock                proof of identity -> 15-minute ticket

  Everything below also needs that ticket, in X-Vault-Ticket:

    GET    /api/v1/vault/folders               folders the caller may open
    POST   /api/v1/vault/folders               create                       Admin+ (Owner-only: Owner)
    PATCH  /api/v1/vault/folders/{id}          rename                       Admin+
    DELETE /api/v1/vault/folders/{id}          only when empty              Admin+
    PUT    /api/v1/vault/folders/{id}/access   which Managers may open it   Admin+
    GET    /api/v1/vault/folders/{id}/files
    POST   /api/v1/vault/folders/{id}/files    raw body, ?name=
    GET    /api/v1/vault/files/{id}/content    download
    DELETE /api/v1/vault/files/{id}            to the bin, for 30 days
    GET    /api/v1/vault/bin                                                Admin+
    POST   /api/v1/vault/files/{id}/restore                                 Admin+
    GET    /api/v1/vault/activity                                           Admin+

Someone without access gets 404 everywhere, and the attempt is recorded.
Audit rows never contain a file or folder name: the general audit log is read
by Admins, who mustn't learn what is in an Owner-only folder. The activity
list looks names up for whoever is asking.
"""

from __future__ import annotations

import hashlib
import uuid
from datetime import UTC, datetime
from typing import Annotated, Any
from urllib.parse import quote

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.vault import VaultBlob, VaultFile, VaultFolder, VaultGrant
from apps.crm_api.services import vault
from shared.audit.service import AuditService
from shared.auth_rbac import levels, step_up
from shared.auth_rbac.dependencies import get_current_principal
from shared.auth_rbac.service import Principal
from shared.db.models.audit import AuditLog
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.db.session import get_session
from shared.security.vault import VaultError, open_file, seal_file

router = APIRouter(prefix="/api/v1/vault", tags=["vault"])
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
PURPOSE = "vault"
_HIDDEN = HTTPException(status.HTTP_404_NOT_FOUND, "Not Found")


async def _record(
    db: AsyncSession,
    p: Principal,
    action: str,
    kind: str,
    entity: uuid.UUID | None = None,
    **after: Any,
) -> None:
    await AuditService(db, p.workspace_id).record(
        action=f"vault.{action}",
        entity_type=kind,
        entity_id=entity,
        actor_id=p.user_id,
        after=after or None,
    )


# ── getting in ────────────────────────────────────────────────────────────
async def _allowed(db: Db, p: Annotated[Principal, Depends(get_current_principal)]) -> Principal:
    if not await vault.has_access(db, p):
        await _record(db, p, "refused", "vault")
        await db.commit()  # the 404 below rolls back; the attempt must stay on record
        raise _HIDDEN
    return p


Allowed = Annotated[Principal, Depends(_allowed)]


async def _unlocked(
    db: Db, p: Allowed, x_vault_ticket: Annotated[str | None, Header()] = None
) -> Principal:
    if not await step_up.holds(db, p, PURPOSE, x_vault_ticket):
        # Not 401: that would make the web app refresh the sign-in and retry.
        raise HTTPException(
            status.HTTP_423_LOCKED, "The vault is locked. Confirm it's you to open it"
        )
    return p


Inside = Annotated[Principal, Depends(_unlocked)]


async def _admin(p: Inside) -> Principal:
    if p.level < levels.ADMIN:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This needs Admin access or higher")
    return p


AdminInside = Annotated[Principal, Depends(_admin)]


async def _folder(
    db: AsyncSession, p: Principal, folder_id: uuid.UUID, *, lock: bool = False
) -> VaultFolder:
    stmt = select(VaultFolder).where(VaultFolder.id == folder_id, vault.visible(p))
    folder = (await db.execute(stmt.with_for_update() if lock else stmt)).scalar_one_or_none()
    if folder is None:
        await _record(db, p, "refused", "vault_folder", folder_id)
        await db.commit()
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Folder not found")
    return folder


async def _file(
    db: AsyncSession, p: Principal, file_id: uuid.UUID, *, deleted: bool = False
) -> VaultFile:
    found = await db.execute(
        select(VaultFile)
        .join(VaultFolder, VaultFolder.id == VaultFile.folder_id)
        .where(
            VaultFile.id == file_id,
            vault.visible(p),
            VaultFile.deleted_at.is_not(None) if deleted else VaultFile.deleted_at.is_(None),
        )
    )
    file = found.scalar_one_or_none()
    if file is None:
        await _record(db, p, "refused", "vault_file", file_id)
        await db.commit()
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found")
    return file


class UnlockIn(BaseModel):
    token: str | None = Field(default=None, max_length=4096)
    password: str | None = Field(default=None, max_length=200)


@router.get("/status")
async def vault_status(db: Db, p: Allowed) -> dict[str, Any]:
    user = await db.get(User, p.user_id)
    assert user is not None
    return {"method": step_up.method_for(user), "minutes": int(step_up.TTL.total_seconds() // 60)}


@router.post("/unlock")
async def unlock(payload: UnlockIn, db: Db, p: Allowed) -> dict[str, Any]:
    try:
        ticket = await step_up.confirm(
            db, p, purpose=PURPOSE, token=payload.token, password=payload.password
        )
    except step_up.StepUpError as exc:
        await _record(db, p, "unlock_failed", "vault")
        await db.commit()
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    await _record(db, p, "unlocked", "vault")
    return {"ticket": ticket, "expires_in": int(step_up.TTL.total_seconds())}


# ── folders ───────────────────────────────────────────────────────────────
def _tidy(v: str) -> str:
    v = " ".join(v.split())
    if not v:
        raise ValueError("name can't be blank")
    return v


class FolderIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    owner_only: bool = False
    _name = field_validator("name")(_tidy)


class FolderPatch(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    _name = field_validator("name")(_tidy)


class GrantIn(BaseModel):
    user_id: uuid.UUID
    can_upload: bool = False


class AccessIn(BaseModel):
    managers: list[GrantIn] = Field(max_length=200)


async def _names(db: AsyncSession, ids: set[uuid.UUID]) -> dict[uuid.UUID, str]:
    rows = await db.execute(select(User).where(User.id.in_(ids)))
    return {u.id: u.full_name or u.email for u in rows.scalars()}


async def _folders_out(
    db: AsyncSession, p: Principal, folders: list[VaultFolder]
) -> list[dict[str, Any]]:
    ids = [f.id for f in folders]
    counts = {
        r.folder_id: (int(r.n), int(r.size))
        for r in await db.execute(
            select(
                VaultFile.folder_id, func.count().label("n"), func.sum(VaultFile.size).label("size")
            )
            .where(VaultFile.folder_id.in_(ids), VaultFile.deleted_at.is_(None))
            .group_by(VaultFile.folder_id)
        )
    }
    grants = list(
        (await db.execute(select(VaultGrant).where(VaultGrant.folder_id.in_(ids)))).scalars()
    )
    people = {
        u.id: u
        for u in (
            await db.execute(select(User).where(User.id.in_({g.user_id for g in grants})))
        ).scalars()
    }
    out = []
    for f in folders:
        files, size = counts.get(f.id, (0, 0))
        mine = [g for g in grants if g.folder_id == f.id]
        row: dict[str, Any] = {
            "id": str(f.id),
            "name": f.name,
            "owner_only": f.owner_only,
            "files": files,
            "size": size,
            "can_upload": p.level >= levels.ADMIN
            or any(g.user_id == p.user_id and g.can_upload for g in mine),
        }
        if p.level >= levels.ADMIN:
            row["managers"] = [
                {
                    "user_id": str(g.user_id),
                    "name": people[g.user_id].full_name or people[g.user_id].email,
                    "can_upload": g.can_upload,
                }
                for g in mine
                # A grant only works while the person is an active Manager.
                if people[g.user_id].is_active and people[g.user_id].level == levels.MANAGER
            ]
        out.append(row)
    return out


@router.get("/folders")
async def list_folders(db: Db, p: Inside) -> dict[str, Any]:
    rows = (
        await db.execute(select(VaultFolder).where(vault.visible(p)).order_by(VaultFolder.name))
    ).scalars()
    out: dict[str, Any] = {
        "folders": await _folders_out(db, p, list(rows)),
        "can_manage": p.level >= levels.ADMIN,
        "max_file": vault.MAX_FILE,
    }
    if p.level >= levels.ADMIN:
        out["used"], out["quota"] = await vault.used(db, p.workspace_id), vault.QUOTA
        managers = await db.execute(
            select(User)
            .where(
                User.workspace_id == p.workspace_id,
                User.level == levels.MANAGER,
                User.is_active.is_(True),
            )
            .order_by(User.full_name)
        )
        out["managers"] = [
            {"id": str(u.id), "name": u.full_name or u.email} for u in managers.scalars()
        ]
    return out


async def _save_name(db: AsyncSession) -> None:
    try:
        async with db.begin_nested():
            await db.flush()
    except IntegrityError as exc:
        # An Admin may hit the name of an Owner-only folder; saying so would
        # reveal it, so the message is the same for every clash.
        raise HTTPException(
            status.HTTP_409_CONFLICT, "That name can't be used. Choose another"
        ) from exc


@router.post("/folders", status_code=status.HTTP_201_CREATED)
async def create_folder(payload: FolderIn, db: Db, p: AdminInside) -> dict[str, Any]:
    if payload.owner_only and p.level < levels.OWNER:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Only an Owner can make an Owner-only folder"
        )
    folder = VaultFolder(workspace_id=p.workspace_id, created_by=p.user_id, **payload.model_dump())
    try:
        async with db.begin_nested():
            db.add(folder)
            await db.flush()
    except IntegrityError as exc:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "That name can't be used. Choose another"
        ) from exc
    await _record(db, p, "folder_created", "vault_folder", folder.id)
    return (await _folders_out(db, p, [folder]))[0]


@router.patch("/folders/{folder_id}")
async def rename_folder(
    folder_id: uuid.UUID, payload: FolderPatch, db: Db, p: AdminInside
) -> dict[str, Any]:
    folder = await _folder(db, p, folder_id, lock=True)
    folder.name = payload.name
    await _save_name(db)
    await _record(db, p, "folder_renamed", "vault_folder", folder.id)
    return (await _folders_out(db, p, [folder]))[0]


@router.delete("/folders/{folder_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_folder(folder_id: uuid.UUID, db: Db, p: AdminInside) -> None:
    folder = await _folder(db, p, folder_id, lock=True)
    held = await db.execute(select(VaultFile.id).where(VaultFile.folder_id == folder.id).limit(1))
    if held.scalar_one_or_none() is not None:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Only an empty folder can be deleted, and files in the bin still count for 30 days",
        )
    await _record(db, p, "folder_deleted", "vault_folder", folder.id)
    await db.delete(folder)
    await db.flush()


@router.put("/folders/{folder_id}/access")
async def set_access(
    folder_id: uuid.UUID, payload: AccessIn, db: Db, p: AdminInside
) -> dict[str, Any]:
    folder = await _folder(db, p, folder_id, lock=True)
    if folder.owner_only and payload.managers:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "An Owner-only folder can't be shared"
        )
    wanted = {g.user_id: g.can_upload for g in payload.managers}
    found = set(
        (
            await db.execute(
                select(User.id).where(
                    User.id.in_(wanted),
                    User.workspace_id == p.workspace_id,
                    User.level == levels.MANAGER,
                    User.is_active.is_(True),
                )
            )
        ).scalars()
    )
    if found != set(wanted):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "A folder can only be shared with active Managers"
        )
    await db.execute(delete(VaultGrant).where(VaultGrant.folder_id == folder.id))
    for user_id, can_upload in wanted.items():
        db.add(
            VaultGrant(
                workspace_id=p.workspace_id,
                created_by=p.user_id,
                folder_id=folder.id,
                user_id=user_id,
                can_upload=can_upload,
            )
        )
    await db.flush()
    names = await _names(db, set(wanted))
    await _record(db, p, "shared", "vault_folder", folder.id, managers=sorted(names.values()))
    return (await _folders_out(db, p, [folder]))[0]


# ── files ─────────────────────────────────────────────────────────────────
async def _files_out(
    db: AsyncSession, p: Principal, files: list[VaultFile]
) -> list[dict[str, Any]]:
    names = await _names(db, {x for f in files for x in (f.created_by, f.deleted_by) if x})
    return [
        {
            "id": str(f.id),
            "folder_id": str(f.folder_id),
            "name": f.name,
            "size": f.size,
            "added_by": names.get(f.created_by, "Former member")
            if f.created_by
            else "Former member",
            "added_at": f.created_at.isoformat(),
            "can_delete": p.level >= levels.ADMIN or f.created_by == p.user_id,
            "deleted_by": names.get(f.deleted_by) if f.deleted_by else None,
            "gone_on": (f.deleted_at + vault.KEEP_DELETED).isoformat() if f.deleted_at else None,
        }
        for f in files
    ]


@router.get("/folders/{folder_id}/files")
async def list_files(folder_id: uuid.UUID, db: Db, p: Inside) -> list[dict[str, Any]]:
    folder = await _folder(db, p, folder_id)
    rows = await db.execute(
        select(VaultFile)
        .where(VaultFile.folder_id == folder.id, VaultFile.deleted_at.is_(None))
        .order_by(func.lower(VaultFile.name), VaultFile.created_at.desc())
    )
    return await _files_out(db, p, list(rows.scalars()))


async def _read(request: Request) -> bytes:
    """The request body, giving up as soon as it is too big."""
    too_big = HTTPException(
        status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
        f"Files can be up to {vault.MAX_FILE // 1024 // 1024} MB",
    )
    if int(request.headers.get("content-length") or 0) > vault.MAX_FILE:
        raise too_big
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > vault.MAX_FILE:
            raise too_big
    return bytes(data)


@router.post("/folders/{folder_id}/files", status_code=status.HTTP_201_CREATED)
async def upload(
    folder_id: uuid.UUID,
    request: Request,
    db: Db,
    p: Inside,
    name: Annotated[str, Query(min_length=1, max_length=500)],
) -> dict[str, Any]:
    folder = await _folder(db, p, folder_id)
    if not await vault.may_upload(db, p, folder):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can open this folder but not add to it")
    cleaned = vault.clean_name(name)
    if not cleaned:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "That file name can't be used")
    data = await _read(request)
    if not data:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "That file is empty")
    # One upload at a time per workspace, so two can't both squeeze under the limit.
    await db.execute(select(Workspace.id).where(Workspace.id == p.workspace_id).with_for_update())
    if await vault.used(db, p.workspace_id) + len(data) > vault.QUOTA:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            f"The vault is full ({vault.QUOTA // 1024 // 1024} MB). Files in the bin count until they are removed",
        )
    file_id = uuid.uuid4()
    wrapped, ciphertext = seal_file(data, context=f"{p.workspace_id}:{file_id}")
    file = VaultFile(
        id=file_id,
        workspace_id=p.workspace_id,
        created_by=p.user_id,
        folder_id=folder.id,
        name=cleaned,
        size=len(data),
        sha256=hashlib.sha256(data).hexdigest(),
        wrapped_key=wrapped,
    )
    db.add(file)
    await db.flush()
    db.add(VaultBlob(file_id=file_id, ciphertext=ciphertext))
    await db.flush()
    await _record(db, p, "uploaded", "vault_file", file_id)
    return (await _files_out(db, p, [file]))[0]


@router.get("/files/{file_id}/content")
async def download(file_id: uuid.UUID, db: Db, p: Inside) -> Response:
    file = await _file(db, p, file_id)
    sealed = (
        await db.execute(select(VaultBlob.ciphertext).where(VaultBlob.file_id == file.id))
    ).scalar_one()
    try:
        data = open_file(file.wrapped_key, sealed, context=f"{p.workspace_id}:{file.id}")
    except VaultError as exc:
        raise HTTPException(
            status.HTTP_500_INTERNAL_SERVER_ERROR, "This file couldn't be opened"
        ) from exc
    await _record(db, p, "downloaded", "vault_file", file.id)
    return Response(
        content=data,
        # Always a download of plain bytes: an uploaded web page must never run here.
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(file.name, safe='')}",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
            "Content-Security-Policy": "sandbox; default-src 'none'",
        },
    )


@router.delete("/files/{file_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_file(file_id: uuid.UUID, db: Db, p: Inside) -> None:
    file = await _file(db, p, file_id)
    if p.level < levels.ADMIN and file.created_by != p.user_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only delete files you added")
    file.deleted_at, file.deleted_by = datetime.now(UTC), p.user_id
    await db.flush()
    await _record(db, p, "deleted", "vault_file", file.id)


@router.get("/bin")
async def deleted_files(db: Db, p: AdminInside) -> list[dict[str, Any]]:
    await vault.purge(db, p.workspace_id)
    rows = await db.execute(
        select(VaultFile)
        .join(VaultFolder, VaultFolder.id == VaultFile.folder_id)
        .where(vault.visible(p), VaultFile.deleted_at.is_not(None))
        .order_by(VaultFile.deleted_at.desc())
    )
    return await _files_out(db, p, list(rows.scalars()))


@router.post("/files/{file_id}/restore")
async def restore(file_id: uuid.UUID, db: Db, p: AdminInside) -> dict[str, Any]:
    file = await _file(db, p, file_id, deleted=True)
    file.deleted_at = file.deleted_by = None
    await db.flush()
    await _record(db, p, "restored", "vault_file", file.id)
    return (await _files_out(db, p, [file]))[0]


# ── activity ──────────────────────────────────────────────────────────────
@router.get("/activity")
async def activity(
    db: Db,
    p: AdminInside,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, Any]:
    folders = {
        f.id: f.name
        for f in (await db.execute(select(VaultFolder).where(vault.visible(p)))).scalars()
    }
    files = {
        f.id: f.name
        for f in (
            await db.execute(select(VaultFile).where(VaultFile.folder_id.in_(folders)))
        ).scalars()
    }
    base = select(AuditLog).where(
        AuditLog.workspace_id == p.workspace_id, AuditLog.action.startswith("vault.")
    )
    total = (await db.execute(select(func.count()).select_from(base.subquery()))).scalar_one()
    rows = list(
        (
            await db.execute(
                base.order_by(AuditLog.created_at.desc(), AuditLog.id).limit(limit).offset(offset)
            )
        ).scalars()
    )
    names = await _names(db, {r.actor_id for r in rows if r.actor_id})

    def about(r: AuditLog) -> str | None:
        if r.entity_type == "vault" or r.entity_id is None:
            return None
        # Gone for good, or somewhere this person can't look: the same words for both.
        return files.get(r.entity_id) or folders.get(r.entity_id) or "something you can't open"

    return {
        "total": total,
        "items": [
            {
                "id": str(r.id),
                "action": r.action.removeprefix("vault."),
                "by": names.get(r.actor_id, "Former member") if r.actor_id else "System",
                "about": about(r),
                "with": (r.after or {}).get("managers"),
                "at": r.created_at.isoformat(),
            }
            for r in rows
        ],
    }


__all__ = ["router"]
