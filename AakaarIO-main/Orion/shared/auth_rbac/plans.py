"""ORION plan enforcement.

A workspace provisioned for an AakaarIO customer carries the plan they pay
for (set from the SSO token on every sign-in). Internal/operator workspaces
have no plan and no limits. What each plan includes is defined once, in
AakaarIO's billing catalog; Orion enforces it:

* seats       — users in the workspace <= entitlements.max_users
* automation  — workflows can be activated only when entitlements.automation
* expiry      — an expired trial/period blocks access until renewed
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from shared.db.models.user import User
from shared.db.models.workspace import Workspace


class PlanLimitError(Exception):
    """The workspace's plan does not include this (message is user-safe)."""


class PlanExpiredError(PlanLimitError):
    pass


def is_expired(workspace: Workspace | None) -> bool:
    if workspace is None or not workspace.plan or workspace.plan_expires_at is None:
        return False
    expires = workspace.plan_expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=UTC)
    return expires <= datetime.now(UTC)


def allows(workspace: Workspace | None, feature: str) -> bool:
    if workspace is None or not workspace.plan:
        return True  # operator workspace: unlimited
    return bool((workspace.entitlements or {}).get(feature))


async def enforce_seat(session: AsyncSession, workspace_id: uuid.UUID) -> None:
    workspace = await session.get(Workspace, workspace_id)
    if workspace is None or not workspace.plan:
        return
    limit = (workspace.entitlements or {}).get("max_users")
    if not limit:
        return
    used = (
        await session.execute(
            select(func.count())
            .select_from(User)
            .where(User.workspace_id == workspace_id, User.is_active.is_(True))
        )
    ).scalar_one()
    if used >= int(limit):
        raise PlanLimitError(f"Your plan includes up to {limit} users; upgrade to add more")


def apply_claims(workspace: Workspace, claims: dict[str, Any]) -> None:
    """Refresh the workspace's plan from AakaarIO's signed SSO claims."""
    ent = claims.get("ent") or {}
    if ent.get("plan"):
        workspace.plan = str(ent["plan"])[:32]
        workspace.entitlements = ent
    exp = claims.get("plan_exp")
    workspace.plan_expires_at = datetime.fromtimestamp(int(exp), tz=UTC) if exp else None


__all__ = [
    "PlanExpiredError",
    "PlanLimitError",
    "allows",
    "apply_claims",
    "enforce_seat",
    "is_expired",
]
