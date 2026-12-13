"""Secure Vault rules.

    Owner     every folder
    Admin     every folder except Owner-only ones
    Manager   only folders shared with them
    others    nothing; the API answers as if the vault didn't exist

Being allowed isn't enough to look inside. The caller must also have just
proved who they are (a 2FA code through AakaarIO), which gives them a ticket
for 15 minutes. The ticket dies with their sessions.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import ColumnElement, delete, false, func, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.vault import VaultFile, VaultFolder, VaultGrant
from shared.auth_rbac import levels
from shared.auth_rbac.service import Principal

MAX_FILE = 20 * 1024 * 1024
# Per workspace, deleted files included until they are purged. The database's
# daily backups carry these bytes too, so this also bounds those.
QUOTA = 500 * 1024 * 1024
KEEP_DELETED = timedelta(days=30)


def visible(p: Principal) -> ColumnElement[bool]:
    """The folders this caller may open."""
    mine = VaultFolder.workspace_id == p.workspace_id
    if p.level == levels.OWNER:
        return mine
    if p.level == levels.ADMIN:
        return mine & VaultFolder.owner_only.is_(False)
    if p.level == levels.MANAGER:
        shared = select(VaultGrant.folder_id).where(VaultGrant.user_id == p.user_id)
        return mine & VaultFolder.owner_only.is_(False) & VaultFolder.id.in_(shared)
    return false()


async def has_access(db: AsyncSession, p: Principal) -> bool:
    """Does the vault exist as far as this caller is concerned?"""
    if p.level >= levels.ADMIN:
        return True
    if p.level < levels.MANAGER:
        return False
    found = await db.execute(select(VaultFolder.id).where(visible(p)).limit(1))
    return found.scalar_one_or_none() is not None


async def may_upload(db: AsyncSession, p: Principal, folder: VaultFolder) -> bool:
    if p.level >= levels.ADMIN:
        return True
    grant = await db.execute(
        select(VaultGrant.can_upload).where(
            VaultGrant.folder_id == folder.id, VaultGrant.user_id == p.user_id
        )
    )
    return bool(grant.scalar_one_or_none())


async def used(db: AsyncSession, workspace_id: uuid.UUID) -> int:
    total = await db.execute(
        select(func.coalesce(func.sum(VaultFile.size), 0)).where(
            VaultFile.workspace_id == workspace_id
        )
    )
    return int(total.scalar_one())


async def purge(db: AsyncSession, workspace_id: uuid.UUID | None = None) -> int:
    """Remove files deleted more than 30 days ago, for good."""
    gone = await db.execute(
        delete(VaultFile)
        .where(
            VaultFile.deleted_at < datetime.now(UTC) - KEEP_DELETED,
            VaultFile.workspace_id == workspace_id if workspace_id else true(),
        )
        .returning(VaultFile.id)
    )
    return len(list(gone.scalars()))


def clean_name(raw: str) -> str:
    """A plain file name: no folders, no control characters, no trailing dots."""
    name = raw.replace("\\", "/").rsplit("/", 1)[-1]
    name = "".join(c for c in name if c.isprintable() and c not in '<>:"|?*').strip(" .")
    if len(name) > 200:
        stem, dot, ext = name.rpartition(".")
        name = f"{stem[: 199 - len(ext)]}.{ext}" if dot and len(ext) <= 10 else name[:200]
    return name


__all__ = [
    "KEEP_DELETED",
    "MAX_FILE",
    "QUOTA",
    "clean_name",
    "has_access",
    "may_upload",
    "purge",
    "used",
    "visible",
]
