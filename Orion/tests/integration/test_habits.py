"""Habits are personal: streaks come from the days marked, and nobody else sees them."""

from __future__ import annotations

from datetime import timedelta

import pytest
from httpx import AsyncClient

from apps.crm_api.routers.habits import _streaks
from apps.crm_api.services.work import today
from tests.integration.test_access_levels import Company, co  # noqa: F401

pytestmark = pytest.mark.integration
H = "/api/v1/habits"


def test_streaks_count_back_from_today_or_yesterday() -> None:
    t = today()
    d = lambda n: t - timedelta(days=n)  # noqa: E731
    assert _streaks({d(0), d(1), d(2)}, t) == (3, 3)
    assert _streaks({d(1), d(2)}, t) == (2, 2)  # today not done yet: still on a streak
    assert _streaks({d(2), d(3), d(4), d(5)}, t) == (0, 4)  # missed yesterday
    assert _streaks(set(), t) == (0, 0)


async def test_habits_are_private_and_tracked(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
) -> None:
    r = await crm_client.post(
        H, headers=co.h("emp"), json={"name": "  Deep   work ", "color": "info"}
    )
    assert r.status_code == 201, r.text
    hid = r.json()["id"]
    t = today()
    for n in (0, 1, 2):
        day = (t - timedelta(days=n)).isoformat()
        assert (
            await crm_client.post(f"{H}/{hid}/days/{day}", headers=co.h("emp"))
        ).status_code == 204
    # marking twice is harmless
    assert (
        await crm_client.post(f"{H}/{hid}/days/{t.isoformat()}", headers=co.h("emp"))
    ).status_code == 204

    mine = (await crm_client.get(H, headers=co.h("emp"))).json()
    h = mine["habits"][0]
    assert (h["name"], h["done_today"], h["streak"], h["total"]) == ("Deep work", True, 3, 3)
    assert sum(mine["heatmap"]["days"].values()) == 3

    # today undone: the streak holds from yesterday
    await crm_client.delete(f"{H}/{hid}/days/{t.isoformat()}", headers=co.h("emp"))
    h = (await crm_client.get(H, headers=co.h("emp"))).json()["habits"][0]
    assert (h["done_today"], h["streak"]) == (False, 2)

    # the future and the distant past can't be marked
    for bad in (t + timedelta(days=1), t - timedelta(days=30)):
        r = await crm_client.post(f"{H}/{hid}/days/{bad.isoformat()}", headers=co.h("emp"))
        assert r.status_code == 422

    # private: even the Owner can't see or touch it
    assert (await crm_client.get(H, headers=co.h("owner"))).json()["habits"] == []
    for call in (
        crm_client.patch(f"{H}/{hid}", headers=co.h("owner"), json={"name": "x"}),
        crm_client.delete(f"{H}/{hid}", headers=co.h("owner")),
        crm_client.post(f"{H}/{hid}/days/{t.isoformat()}", headers=co.h("owner")),
    ):
        assert (await call).status_code == 404

    r = await crm_client.patch(f"{H}/{hid}", headers=co.h("emp"), json={"archived": True})
    assert r.status_code == 200
    assert (await crm_client.get(H, headers=co.h("emp"))).json()["habits"] == []
    assert (await crm_client.delete(f"{H}/{hid}", headers=co.h("emp"))).status_code == 204
