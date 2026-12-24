"""Team access: what an Owner or Admin can hand a team, picked from a list.

Each item on the list is a few permission codes, named the way people think of
them ("See the GitHub page", "Use steps that change things"). A team is given
items for all its members or only its leads; one person can also be given an
item, or have it taken back, without changing the rest of the team.

The list holds only things that are safe to hand out. Nothing on it manages
people, billing, connectors, security or the Vault, so a team can't be made
Admin by accident.

Team access only adds to what a person's level gives them, and an explicit
deny on the person (AEGIS) still wins: `pdp.effective_permissions` applies the
denies after this. The one exception is the company setting "GitHub only for
teams given access", which takes the GitHub page away from levels below Admin
unless one of their teams has it.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


@dataclass(frozen=True)
class Item:
    id: str
    group: str
    label: str
    description: str
    grants: frozenset[str]
    #: Items it can't work without; giving it gives them too.
    needs: tuple[str, ...] = ()


ITEMS: tuple[Item, ...] = (
    Item("databelt.view", "Data Belt", "See sources, pipelines and runs",
         "Open the Data Belt and look around. Nothing can be changed.",
         frozenset({"databelt:read", "sources:read", "pipelines:read", "runs:read"})),
    Item("databelt.warehouse", "Data Belt", "See the warehouse and metrics",
         "Read warehouse tables and the semantic layer's metrics.",
         frozenset({"databelt:read", "warehouse:read", "semantic:read"}), needs=("databelt.view",)),
    Item("github.view", "GitHub", "See the GitHub page",
         "Activity, commits, branches, pull requests and issues of the repositories the company connected.",
         frozenset({"github:read"})),
    Item("github.report", "GitHub", "Report issues",
         "Open issues straight into the repositories an Admin opened for it.",
         frozenset({"github:report"}), needs=("github.view",)),
    Item("automations.own", "Automations", "Build and run their own automations",
         "Build, test, schedule and run automations they made: Ask Your Data, Nova writing, conditions, "
         "waits and dashboard cards. They see only their own.",
         frozenset({"automations:own"})),
    Item("automations.act", "Automations", "Use steps that change things",
         "In their own automations: create tasks, assign or update leads, move deals, add calendar events, "
         "send email or Slack, call web addresses and open GitHub issues.",
         frozenset({"automations:act"}), needs=("automations.own",)),
    Item("analytics.view", "Reports and Analytics", "See analytics",
         "The CRM's analytics and metrics.",
         frozenset({"analytics:read"})),
)  # fmt: skip
BY_ID = {i.id: i for i in ITEMS}
#: Taken away from levels below Admin when the company keeps GitHub for teams given it.
GITHUB = frozenset({"github:read", "github:report"})


def with_needs(ids: set[str]) -> set[str]:
    """The items, and everything they need."""
    out: set[str] = set()
    todo = [i for i in ids if i in BY_ID]
    while todo:
        i = todo.pop()
        if i not in out:
            out.add(i)
            todo += [n for n in BY_ID[i].needs if n not in out]
    return out


def closed(ids: set[str]) -> set[str]:
    """Drop any item whose needs aren't all there (after something was taken away)."""
    out = set(ids)
    while bad := {i for i in out if any(n not in out for n in BY_ID[i].needs)}:
        out -= bad
    return out


def codes_of(ids: set[str]) -> set[str]:
    """The permission codes of a finished set of items (needs already settled)."""
    return {c for i in ids if i in BY_ID for c in BY_ID[i].grants}


# team_members is ORION's table (apps/crm_api/models/team.py): read here as SQL
# so the shared layer doesn't import the app.
_MINE = text(
    """
    SELECT a.team_id, a.item, a.effect
    FROM team_access a
    JOIN team_members m ON m.team_id = a.team_id AND m.user_id = :u
    WHERE a.workspace_id = :w
      AND (a.applies_to = 'members'
           OR (a.applies_to = 'leads' AND m.role = 'lead')
           OR (a.applies_to = 'person' AND a.user_id = :u))
    """
)


_DIRECT = text(
    "SELECT item, effect FROM team_access WHERE workspace_id = :w AND team_id IS NULL AND user_id = :u"
)


async def items_for(
    db: AsyncSession, workspace_id: uuid.UUID, user_id: uuid.UUID, *, blocks: bool = True
) -> dict[str, set[uuid.UUID | None]]:
    """The items this person holds, each with where it comes from: the teams that
    give it, and None when it was given to them directly.

    Team by team: what it gives (with what that needs), less what it takes back from
    them, less whatever then lacks something it needs. Another team can still give
    an item one team took back. Then what was given to them directly; then what is
    blocked for them directly, which no team can give back (`blocks=False`: where
    each item would come from, before that, for showing it)."""
    rows = (await db.execute(_MINE, {"w": workspace_id, "u": user_id})).all()
    held: dict[str, set[uuid.UUID | None]] = {}
    for team in {r.team_id for r in rows}:
        mine = [r for r in rows if r.team_id == team]
        given = with_needs({r.item for r in mine if r.effect == "grant"})
        for item in closed(given - {r.item for r in mine if r.effect == "exclude"}):
            held.setdefault(item, set()).add(team)
    direct = (await db.execute(_DIRECT, {"w": workspace_id, "u": user_id})).all()
    for item in with_needs({r.item for r in direct if r.effect == "grant"}):
        held.setdefault(item, set()).add(None)
    blocked = {r.item for r in direct if r.effect == "exclude"} if blocks else set()
    keep = closed(set(held) - blocked)
    return {i: src for i, src in held.items() if i in keep}


async def github_by_team(db: AsyncSession, workspace_id: uuid.UUID) -> bool:
    got = await db.scalar(
        text("SELECT access_settings ->> 'github_by_team' FROM workspaces WHERE id = :w"),
        {"w": workspace_id},
    )
    return got == "true"


__all__ = ["BY_ID", "GITHUB", "ITEMS", "Item", "closed", "codes_of", "github_by_team", "items_for", "with_needs"]
