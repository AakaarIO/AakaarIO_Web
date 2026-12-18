"""Time zones on /auth/me: set, cleared, validated, and the fallback order."""

from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from shared.db.models.user import User

pytestmark = pytest.mark.integration

ME = "/api/v1/auth/me"


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def test_default_is_india_time(crm_client: AsyncClient, token: str) -> None:
    body = (await crm_client.get(ME, headers=_auth(token))).json()
    assert body["timezone"] is None
    assert body["workspace_timezone"] is None
    assert body["effective_timezone"] == "Asia/Kolkata"


async def test_person_sets_and_clears_their_zone(crm_client: AsyncClient, token: str) -> None:
    r = await crm_client.patch(ME, json={"timezone": "America/New_York"}, headers=_auth(token))
    assert r.status_code == 200
    assert r.json()["timezone"] == "America/New_York"
    assert r.json()["effective_timezone"] == "America/New_York"
    assert r.json()["full_name"] == "Ada Lovelace"  # name untouched

    cleared = await crm_client.patch(ME, json={"timezone": ""}, headers=_auth(token))
    assert cleared.json()["timezone"] is None
    assert cleared.json()["effective_timezone"] == "Asia/Kolkata"


async def test_unknown_zone_is_refused(crm_client: AsyncClient, token: str) -> None:
    for bad in ("Mars/Olympus", "../../etc/passwd"):
        r = await crm_client.patch(ME, json={"timezone": bad}, headers=_auth(token))
        assert r.status_code == 422


async def test_workspace_default_needs_an_admin(
    crm_client: AsyncClient, session: AsyncSession, user: User, token: str
) -> None:
    refused = await crm_client.patch(ME, json={"workspace_timezone": "UTC"}, headers=_auth(token))
    assert refused.status_code == 403

    user.level = 4
    await session.flush()
    ok = await crm_client.patch(ME, json={"workspace_timezone": "UTC"}, headers=_auth(token))
    assert ok.status_code == 200
    assert ok.json()["workspace_timezone"] == "UTC"
    assert ok.json()["effective_timezone"] == "UTC"  # nobody picked their own

    mine = await crm_client.patch(ME, json={"timezone": "Europe/London"}, headers=_auth(token))
    assert mine.json()["effective_timezone"] == "Europe/London"  # theirs wins


async def test_name_only_still_works(crm_client: AsyncClient, token: str) -> None:
    r = await crm_client.patch(ME, json={"full_name": "Ada King"}, headers=_auth(token))
    assert r.status_code == 200
    assert r.json()["full_name"] == "Ada King"
