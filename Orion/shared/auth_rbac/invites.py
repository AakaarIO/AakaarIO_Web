"""Workspace invitations: create a link, look at it, accept it.

Accepting needs both halves: the secret link, and an AakaarIO sign-in with the
invited email address. A forwarded link, or someone else signing up with that
address, is not enough on its own.
"""

from __future__ import annotations

import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from shared.audit.service import AuditService
from shared.auth_rbac import levels
from shared.auth_rbac.plans import enforce_seat
from shared.auth_rbac.repository import UserRepository
from shared.db.models.invite import WorkspaceInvite
from shared.db.models.user import User
from shared.db.models.workspace import Workspace

TTL = timedelta(days=7)


class InviteError(Exception):
    """The invitation can't be used (message is user-safe)."""


_GONE = "This invitation is no longer valid. Ask whoever invited you for a new link."


def new_secret() -> tuple[str, str]:
    """(secret for the link, hash to store)"""
    secret = secrets.token_urlsafe(32)
    return secret, _hash(secret)


def _hash(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


async def find_open(
    db: AsyncSession, secret: str, *, lock: bool = False
) -> tuple[WorkspaceInvite, Workspace, User]:
    """The pending invitation behind a link, its workspace and who sent it.

    An invitation is only as good as its sender: once they leave or lose the
    level it took to send it, it stops working.
    """
    stmt = select(WorkspaceInvite).where(WorkspaceInvite.token_hash == _hash(secret))
    invite = (
        await db.execute(stmt.with_for_update() if lock else stmt)
    ).scalar_one_or_none()
    if invite is None or invite.status != "pending" or invite.expires_at <= datetime.now(UTC):
        raise InviteError(_GONE)
    sender = await db.get(User, invite.created_by) if invite.created_by else None
    if sender is None or not sender.is_active:
        raise InviteError(_GONE)
    if sender.level < levels.MANAGER or (
        sender.level <= invite.level and sender.level != levels.OWNER
    ):
        raise InviteError(_GONE)
    workspace = await db.get(Workspace, invite.workspace_id)
    assert workspace is not None  # FK
    return invite, workspace, sender


async def accept(
    db: AsyncSession, secret: str, *, email: str, name: str, external_ref: str, password: str
) -> tuple[User, Workspace]:
    invite, workspace, _ = await find_open(db, secret, lock=True)
    if invite.email != email:
        raise InviteError(
            f"This invitation was sent to {invite.email}. Sign in to AakaarIO with that address."
        )
    users = UserRepository(db, workspace.id)
    if await users.get_by_email(email) is not None:
        raise InviteError("You already have an account in this workspace.")
    await db.execute(select(Workspace.id).where(Workspace.id == workspace.id).with_for_update())
    await enforce_seat(db, workspace.id)

    boss = await db.get(User, invite.manager_id) if invite.manager_id else None
    if boss is None or not boss.is_active or boss.level <= invite.level:
        boss = None
    user = await users.create(
        email=email,
        full_name=name,
        hashed_password=password,
        external_ref=external_ref,
        manager_id=boss.id if boss else None,
        created_by=invite.created_by,
    )
    await levels.apply_level(db, user, invite.level)
    invite.status = "accepted"
    invite.accepted_by = user.id
    await db.flush()
    await AuditService(db, workspace.id).record(
        action="access.invite_accepted",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        after={"email": email, "level": levels.LEVEL_NAMES[invite.level]},
    )
    return user, workspace


async def memberships(db: AsyncSession, external_ref: str) -> list[tuple[User, Workspace]]:
    """Every workspace this AakaarIO account is an active member of, newest first."""
    rows = await db.execute(
        select(User, Workspace)
        .join(Workspace, Workspace.id == User.workspace_id)
        .where(User.external_ref == external_ref, User.is_active.is_(True))
        .order_by(User.created_at.desc(), User.id)
    )
    return [(u, w) for u, w in rows.all()]


__all__ = ["TTL", "InviteError", "accept", "find_open", "memberships", "new_secret"]
