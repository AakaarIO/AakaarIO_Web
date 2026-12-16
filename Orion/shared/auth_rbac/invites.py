"""Workspace invitations: create a link, look at it, accept it.

Accepting needs both halves: the secret link, and proof of the invited
mailbox: either an AakaarIO sign-in with that address, or a code emailed to
it (invite_signup.py). A forwarded link alone is not enough.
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
_NOT_FOUND = (
    "This invitation link isn't valid. It may be incomplete, or a newer invitation "
    "replaced it. Open the latest email, or ask whoever invited you to send it again."
)


def new_secret() -> tuple[str, str]:
    """(secret for the link, hash to store)"""
    secret = secrets.token_urlsafe(32)
    return secret, _hash(secret)


def _hash(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


async def find_open(
    db: AsyncSession,
    secret: str | None = None,
    *,
    token_hash: str | None = None,
    lock: bool = False,
) -> tuple[WorkspaceInvite, Workspace, User]:
    """The pending invitation behind a link, its workspace and who sent it.

    Only someone holding the link learns why it can't be used. An invitation
    is only as good as its sender: once they leave or lose the level it took
    to send it, it stops working.
    """
    digest = token_hash or _hash(secret or "")
    stmt = select(WorkspaceInvite).where(WorkspaceInvite.token_hash == digest)
    invite = (await db.execute(stmt.with_for_update() if lock else stmt)).scalar_one_or_none()
    if invite is None:
        raise InviteError(_NOT_FOUND)
    if invite.status == "accepted":
        raise InviteError("This invitation was already used. Sign in to ORION instead.")
    if invite.status != "pending":
        raise InviteError("This invitation was cancelled. Ask whoever invited you for a new one.")
    if invite.expires_at <= datetime.now(UTC):
        raise InviteError(
            f"This invitation expired on {invite.expires_at:%d %b %Y}. "
            "Ask whoever invited you to send it again."
        )
    sender = await db.get(User, invite.created_by) if invite.created_by else None
    if (
        sender is None
        or not sender.is_active
        or sender.level < levels.MANAGER
        or (sender.level <= invite.level and sender.level != levels.OWNER)
    ):
        raise InviteError(
            "The person who invited you can no longer add people. Ask an Admin to invite you again."
        )
    workspace = await db.get(Workspace, invite.workspace_id)
    assert workspace is not None  # FK
    return invite, workspace, sender


async def accept(
    db: AsyncSession,
    secret: str | None = None,
    *,
    token_hash: str | None = None,
    email: str,
    name: str,
    external_ref: str | None,
    password: str,
) -> tuple[User, Workspace]:
    """`password` is already hashed (or unusable, for AakaarIO-only accounts)."""
    invite, workspace, _ = await find_open(db, secret, token_hash=token_hash, lock=True)
    if invite.email != email:
        raise InviteError(
            f"This invitation was sent to {invite.email}. Sign in to AakaarIO with that address."
        )
    users = UserRepository(db, workspace.id)
    if await users.get_by_email(email) is not None:
        raise InviteError("You already have an account in this workspace. Sign in instead.")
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


def token_hash(secret: str) -> str:
    return _hash(secret)


__all__ = [
    "TTL",
    "InviteError",
    "accept",
    "find_open",
    "memberships",
    "new_secret",
    "token_hash",
]
