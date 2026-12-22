"""Repeating and all-day meetings: one event per date, one email per series,
and "this and later dates" cancels the rest of the series."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.people_ops import Notification
from apps.crm_api.services import notify as nt
from shared.db.models.user import User
from tests.integration.test_access_levels import Company, co  # noqa: F401

pytestmark = pytest.mark.integration

V = "/api/v1"


@pytest.fixture(autouse=True)
def _no_background_send(monkeypatch: pytest.MonkeyPatch) -> None:
    async def later() -> None:
        return None

    monkeypatch.setattr(nt, "deliver_soon", later)


async def _email(session: AsyncSession, c: Company, who: str) -> str:
    u = await session.get(User, uuid.UUID(c.ids[who]))
    assert u is not None
    return u.email


async def _notes(session: AsyncSession, c: Company, who: str) -> list[Notification]:
    rows = await session.execute(
        select(Notification)
        .where(Notification.user_id == uuid.UUID(c.ids[who]))
        .order_by(Notification.created_at)
    )
    return list(rows.scalars())


def _span(start: datetime, hours: float = 1) -> dict[str, str]:
    return {"start_at": start.isoformat(), "end_at": (start + timedelta(hours=hours)).isoformat()}


async def test_a_repeating_meeting_makes_one_event_per_date_and_one_email(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    first = datetime.now(UTC).replace(microsecond=0) + timedelta(days=2)
    emp = await _email(session, co, "emp")
    before = len(await _notes(session, co, "emp"))
    r = await crm_client.post(
        f"{V}/calendar/events",
        headers=co.h("owner"),
        json={
            "title": "Stand-up",
            **_span(first, 0.25),
            "invitees": [emp],
            "google_meet": False,
            "repeats": [_span(first + timedelta(days=d), 0.25) for d in (1, 2, 5)],
        },
    )
    assert r.status_code == 201, r.text
    made = r.json()
    assert made["count"] == 4 and made["series_id"]

    listed = (await crm_client.get(
        f"{V}/calendar/events",
        headers=co.h("owner"),
        params={"start": first.isoformat(), "end": (first + timedelta(days=10)).isoformat()},
    )).json()
    series = [e for e in listed if e["series_id"] == made["series_id"]]
    assert len(series) == 4
    assert {e["title"] for e in series} == {"Stand-up"}

    # one invitation for the whole series, listing the later dates
    new = (await _notes(session, co, "emp"))[before:]
    assert [n.title for n in new] == ["Invitation: Stand-up"]
    assert "4 dates" in new[0].body
    assert "Repeats" in dict(new[0].facts or [])

    # one date can change on its own
    later = sorted(series, key=lambda e: e["start_at"])
    one = later[1]
    moved = datetime.fromisoformat(one["start_at"]) + timedelta(hours=2)
    r = await crm_client.patch(
        f"{V}/calendar/events/{one['id']}",
        headers=co.h("owner"),
        json={
            "title": "Stand-up (late)",
            **_span(moved, 0.25),
            "invitees": [emp],
            "google_meet": False,
        },
    )
    assert r.status_code == 200, r.text
    assert r.json()["series_id"] == made["series_id"]

    # "this and later dates" from the 2nd date leaves only the 1st
    r = await crm_client.delete(
        f"{V}/calendar/events/{one['id']}", headers=co.h("owner"), params={"following": "true"}
    )
    assert r.status_code == 204
    left = (await crm_client.get(
        f"{V}/calendar/events",
        headers=co.h("owner"),
        params={"start": first.isoformat(), "end": (first + timedelta(days=10)).isoformat()},
    )).json()
    assert [e["id"] for e in left if e["series_id"] == made["series_id"]] == [later[0]["id"]]
    cancel = (await _notes(session, co, "emp"))[-1]
    assert cancel.title == "Cancelled: Stand-up (late)"
    assert "2 later dates" in cancel.body

    # a plain delete takes one date only
    r = await crm_client.delete(f"{V}/calendar/events/{later[0]['id']}", headers=co.h("owner"))
    assert r.status_code == 204


async def test_all_day_and_the_limits_of_a_series(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
) -> None:
    day = (datetime.now(UTC) + timedelta(days=3)).replace(hour=0, minute=0, second=0, microsecond=0)
    r = await crm_client.post(
        f"{V}/calendar/events",
        headers=co.h("owner"),
        json={"title": "Offsite", **_span(day, 24), "all_day": True, "google_meet": False},
    )
    assert r.status_code == 201, r.text
    assert r.json()["all_day"] is True and r.json()["series_id"] is None and r.json()["count"] == 1

    base = {"title": "Bad", **_span(day + timedelta(hours=9)), "google_meet": False}
    bad = [
        [_span(day + timedelta(hours=9))],  # the first date again
        [_span(day - timedelta(days=1))],  # before the first date
        [_span(day + timedelta(days=400))],  # more than a year out
        [_span(day + timedelta(days=d, hours=9)) for d in range(1, 61)],  # 61 dates
    ]
    for repeats in bad:
        r = await crm_client.post(
            f"{V}/calendar/events", headers=co.h("owner"), json={**base, "repeats": repeats}
        )
        assert r.status_code == 422, r.text

    # dates are fixed at creation: an update can't add repeats
    one = (await crm_client.post(f"{V}/calendar/events", headers=co.h("owner"), json=base)).json()
    r = await crm_client.patch(
        f"{V}/calendar/events/{one['id']}",
        headers=co.h("owner"),
        json={**base, "repeats": [_span(day + timedelta(days=1, hours=9))]},
    )
    assert r.status_code == 422


async def test_a_capsule_books_a_series_only_when_every_date_is_free(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    room = await crm_client.post(
        f"{V}/syncup/rooms",
        headers=co.h("owner"),
        json={"name": "Daily desk", "access": "members", "member_ids": [co.ids["emp"]]},
    )
    assert room.status_code == 201, room.text
    rid = room.json()["id"]
    first = datetime.now(UTC).replace(microsecond=0) + timedelta(days=2)
    base = {"title": "Desk sync", "video": "none"}

    # something already booked on the 3rd date: the whole series is refused
    clash = await crm_client.post(
        f"{V}/syncup/rooms/{rid}/meetings",
        headers=co.h("owner"),
        json={**base, "title": "Other", **_span(first + timedelta(days=2))},
    )
    assert clash.status_code == 201, clash.text
    repeats = [_span(first + timedelta(days=d)) for d in (1, 2, 3)]
    r = await crm_client.post(
        f"{V}/syncup/rooms/{rid}/meetings",
        headers=co.h("owner"),
        json={**base, **_span(first), "repeats": repeats},
    )
    assert r.status_code == 409, r.text

    # free again: four meetings, one series
    assert (await crm_client.delete(
        f"{V}/syncup/rooms/{rid}/meetings/{clash.json()['id']}", headers=co.h("owner")
    )).status_code == 204
    r = await crm_client.post(
        f"{V}/syncup/rooms/{rid}/meetings",
        headers=co.h("owner"),
        json={**base, **_span(first), "repeats": repeats},
    )
    assert r.status_code == 201, r.text
    assert r.json()["count"] == 4 and r.json()["series_id"]
    listed = (await crm_client.get(f"{V}/syncup/rooms/{rid}/meetings", headers=co.h("emp"))).json()
    assert len([m for m in listed if m["series_id"] == r.json()["series_id"]]) == 4

    # cancelling the first with following=true clears the series
    r = await crm_client.delete(
        f"{V}/syncup/rooms/{rid}/meetings/{r.json()['id']}",
        headers=co.h("owner"),
        params={"following": "true"},
    )
    assert r.status_code == 204
    listed = (await crm_client.get(f"{V}/syncup/rooms/{rid}/meetings", headers=co.h("emp"))).json()
    assert listed == []
