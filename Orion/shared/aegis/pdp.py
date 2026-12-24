"""The AEGIS Policy Decision Point.

One place decides what a person or an agent may do (docs/brain/orion-aegis.md):

    roles (RBAC, per level)  ->  + what their teams were given (team access)
                             ->  + active time-limited grants (JIT)
                             ->  - active explicit denies (deny always wins)

Routers stay the enforcement point (`require_permission`); they read the
result through `Principal.permissions`, which `AuthService.load_principal`
fills from `effective_permissions` on every request, so a new deny or an
expired grant takes effect on the next call, without new tokens.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from shared.aegis import team_access
from shared.db.models.aegis import AccessPolicy, AgentIdentity

#: Permissions an agent can never hold, whatever it is given: an agent must not
#: change who can do what, including its own access (spec §7).
AGENT_FORBIDDEN = frozenset(
    {"aegis:write", "workspace:admin", "api_keys:write", "webhooks:write", "integrations:write"}
)

AGENT_CAPABILITIES = (
    "read",
    "analyze",
    "generate",
    "recommend",
    "execute",
    "modify",
    "delete",
    "administer",
)


def matches(pattern: str, code: str) -> bool:
    """`leads:write` matches itself, `leads:*` and `*`."""
    if pattern in ("*", code):
        return True
    resource, _, action = pattern.partition(":")
    return action == "*" and code.partition(":")[0] == resource


def apply_policies(
    base: Iterable[str], grants: Iterable[str], denies: Iterable[str]
) -> frozenset[str]:
    """(base | grants) minus anything a deny matches. Grants never carry wildcards."""
    denies = tuple(denies)
    held = set(base) | {g for g in grants if "*" not in g}
    return frozenset(code for code in held if not any(matches(d, code) for d in denies))


async def active_policies(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    *,
    user_id: uuid.UUID | None = None,
    agent_id: uuid.UUID | None = None,
) -> tuple[set[str], set[str]]:
    """(granted, denied) permission codes in force right now for one subject."""
    subject = AccessPolicy.user_id == user_id if user_id else AccessPolicy.agent_id == agent_id
    now = datetime.now(UTC)
    rows = await db.execute(
        select(AccessPolicy.effect, AccessPolicy.permission).where(
            AccessPolicy.workspace_id == workspace_id,
            subject,
            AccessPolicy.revoked_at.is_(None),
            or_(AccessPolicy.expires_at.is_(None), AccessPolicy.expires_at > now),
        )
    )
    grants: set[str] = set()
    denies: set[str] = set()
    for effect, permission in rows.all():
        (denies if effect == "deny" else grants).add(permission)
    return grants, denies


ADMIN = 4  # shared/auth_rbac/levels.py; not imported, to keep this module free of FastAPI


async def base_permissions(
    db: AsyncSession, workspace_id: uuid.UUID, user_id: uuid.UUID, role_codes: Iterable[str], level: int | None
) -> tuple[set[str], dict[str, set[uuid.UUID | None]]]:
    """What their level and their teams give them, before grants and denies.
    Also returns the team-access items they hold, with the teams that give each."""
    codes = set(role_codes)
    if level is not None and level < ADMIN and await team_access.github_by_team(db, workspace_id):
        codes -= team_access.GITHUB  # the company keeps GitHub for teams given it
    items = await team_access.items_for(db, workspace_id, user_id)
    return codes | team_access.codes_of(set(items)), items


async def effective_permissions(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    user_id: uuid.UUID,
    role_codes: Iterable[str],
    level: int | None = None,
) -> frozenset[str]:
    codes, _ = await base_permissions(db, workspace_id, user_id, role_codes, level)
    grants, denies = await active_policies(db, workspace_id, user_id=user_id)
    return apply_policies(codes, grants, denies)


async def agent_permissions(
    db: AsyncSession, agent: AgentIdentity, owner_permissions: frozenset[str] | None
) -> frozenset[str]:
    """What an agent may do now: its own list, within what its owner can do now.

    `owner_permissions` is None when the owner is gone or deactivated, which
    stops the agent too.
    """
    if not agent.is_active or agent.revoked_at is not None or owner_permissions is None:
        return frozenset()
    grants, denies = await active_policies(db, agent.workspace_id, agent_id=agent.id)
    own = apply_policies(agent.permissions, grants, denies)
    return frozenset(c for c in own if c in owner_permissions and c not in AGENT_FORBIDDEN)


@dataclass(frozen=True, slots=True)
class Decision:
    allowed: bool
    permission: str
    reason: str


async def explain(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    user_id: uuid.UUID,
    role_codes: frozenset[str],
    permission: str,
    level: int | None = None,
) -> Decision:
    """Why `permission` is allowed or denied for this person — for the Security panel."""
    grants, denies = await active_policies(db, workspace_id, user_id=user_id)
    if any(matches(d, permission) for d in denies):
        return Decision(False, permission, "An explicit deny policy blocks it")
    codes, items = await base_permissions(db, workspace_id, user_id, role_codes, level)
    if permission in role_codes and permission in codes:
        return Decision(True, permission, "Granted by their role")
    sources = {t for i, ts in items.items() if permission in team_access.BY_ID[i].grants for t in ts}
    teams = [t for t in sources if t is not None]
    if teams:
        names = sorted((await db.execute(text("SELECT name FROM teams WHERE id = ANY(:ids)"), {"ids": teams})).scalars())
        return Decision(True, permission, f"Given to their team{'s' if len(names) > 1 else ''}: {', '.join(names)}")
    if None in sources:
        return Decision(True, permission, "Given to them directly")
    if permission in role_codes:
        return Decision(False, permission, "The company keeps the GitHub page for teams given it")
    if permission in grants:
        return Decision(True, permission, "Granted for a limited time (Just-in-Time)")
    return Decision(False, permission, "Not granted (deny by default)")


__all__ = [
    "AGENT_CAPABILITIES",
    "AGENT_FORBIDDEN",
    "Decision",
    "active_policies",
    "agent_permissions",
    "apply_policies",
    "effective_permissions",
    "explain",
    "matches",
]
