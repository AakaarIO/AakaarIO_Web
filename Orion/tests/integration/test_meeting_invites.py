"""Meeting emails carry a calendar invite, the organiser gets a copy, and the
organiser can see who the invite reached (QA round of 17 Dec 2026: ORN-05)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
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


def _meeting(start: datetime, invitees: list[str]) -> dict[str, object]:
    return {
        "title": "Design review",
        "start_at": start.isoformat(),
        "end_at": (start + timedelta(hours=1)).isoformat(),
        "invitees": invitees,
        "location": "Room 4",
        "google_meet": False,
    }


async def test_invites_carry_a_calendar_file_and_the_organiser_gets_a_copy(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    start = datetime.now(UTC).replace(microsecond=0) + timedelta(days=3)
    emp = await _email(session, co, "emp")
    owner = await _email(session, co, "owner")
    r = await crm_client.post(
        f"{V}/calendar/events", headers=co.h("owner"), json=_meeting(start, [emp, owner])
    )
    assert r.status_code == 201, r.text
    eid = r.json()["id"]

    invite = (await _notes(session, co, "emp"))[-1]
    assert invite.title == "Invitation: Design review"
    assert invite.calendar_method == "REQUEST"
    ics = invite.calendar_ics or ""
    flat = ics.replace("\r\n ", "")  # long lines are folded; join them to search
    assert f"UID:{eid}@orion.aakaario.com" in flat
    assert "SUMMARY:Design review" in flat and "LOCATION:Room 4" in flat
    assert (
        f"ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:{emp.lower()}" in flat
    )
    assert f"mailto:{owner}" in flat  # the organiser

    # the organiser, who is also on the list, gets a confirmation with the invite
    mine = (await _notes(session, co, "owner"))[-1]
    assert mine.title == "Scheduled: Design review"
    assert "1 person was invited" in mine.body
    assert mine.calendar_method == "REQUEST"

    # the email that goes out has the invite attached
    email = nt.render(invite, name="Emp", workspace="Acme")
    assert email.calendar == ("REQUEST", ics)

    # cancelling sends a CANCEL for the same UID, though the meeting is deleted
    assert (
        await crm_client.delete(f"{V}/calendar/events/{eid}", headers=co.h("owner"))
    ).status_code == 204
    cancel = (await _notes(session, co, "emp"))[-1]
    assert cancel.calendar_method == "CANCEL"
    assert f"UID:{eid}@orion.aakaario.com" in (cancel.calendar_ics or "")
    assert "STATUS:CANCELLED" in (cancel.calendar_ics or "")


async def test_the_organiser_sees_who_the_invite_reached(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    start = datetime.now(UTC).replace(microsecond=0) + timedelta(days=4)
    emp, emp2 = await _email(session, co, "emp"), await _email(session, co, "emp2")
    r = await crm_client.post(
        f"{V}/calendar/events",
        headers=co.h("lead"),
        json=_meeting(start, [emp, emp2, "client@outside.example.org"]),
    )
    assert r.status_code == 201, r.text
    eid = r.json()["id"]

    # emp's email went out; emp2's was refused by the mail server
    await session.execute(
        update(Notification)
        .where(
            Notification.user_id == uuid.UUID(co.ids["emp"]),
            Notification.entity_id == uuid.UUID(eid),
        )
        .values(email_status="sent", sent_at=datetime.now(UTC))
    )
    await session.execute(
        update(Notification)
        .where(
            Notification.user_id == uuid.UUID(co.ids["emp2"]),
            Notification.entity_id == uuid.UUID(eid),
        )
        .values(email_status="failed", last_error="550 mailbox unavailable")
    )
    await session.flush()

    r = await crm_client.get(f"{V}/calendar/events/{eid}/invites", headers=co.h("lead"))
    assert r.status_code == 200, r.text
    by_email = {row["email"]: row for row in r.json()}
    assert by_email[emp.lower()]["status"] == "sent"
    assert by_email[emp2.lower()]["status"] == "failed"
    assert (
        by_email[emp2.lower()]["reason"] == "The mail server didn't accept it"
    )  # no raw server text
    assert by_email["client@outside.example.org"]["status"] == "none"

    # an invitee who isn't the organiser or a manager can't see the list
    assert (
        await crm_client.get(f"{V}/calendar/events/{eid}/invites", headers=co.h("emp"))
    ).status_code == 403
    # a manager can
    assert (
        await crm_client.get(f"{V}/calendar/events/{eid}/invites", headers=co.h("manager"))
    ).status_code == 200


async def test_each_person_sees_their_own_part_in_an_event(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    """The calendar is shared, so the side panel's counts rest on `your_role`:
    organiser for whoever made it, invited for whoever is on it, none for the rest."""
    start = datetime.now(UTC).replace(microsecond=0) + timedelta(days=4)
    emp = await _email(session, co, "emp")
    r = await crm_client.post(
        f"{V}/calendar/events", headers=co.h("owner"), json=_meeting(start, [emp.upper()])
    )
    assert r.status_code == 201, r.text
    eid = r.json()["id"]
    assert r.json()["your_role"] == "organiser"
    window = {
        "start": (start - timedelta(hours=1)).isoformat(),
        "end": (start + timedelta(hours=2)).isoformat(),
    }
    try:
        for who, role in (("owner", "organiser"), ("emp", "invited"), ("lead", None)):
            listed = await crm_client.get(f"{V}/calendar/events", headers=co.h(who), params=window)
            assert listed.status_code == 200, listed.text
            mine = [e for e in listed.json() if e["id"] == eid]
            assert len(mine) == 1, who
            assert mine[0]["your_role"] == role, who
    finally:
        await crm_client.delete(f"{V}/calendar/events/{eid}", headers=co.h("owner"))


async def test_an_invitation_links_straight_to_its_meeting(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    """The email's link opens the calendar on that meeting, where its Join card
    reads the one event back."""
    start = datetime.now(UTC).replace(microsecond=0) + timedelta(days=4)
    emp = await _email(session, co, "emp")
    r = await crm_client.post(
        f"{V}/calendar/events", headers=co.h("owner"), json=_meeting(start, [emp])
    )
    assert r.status_code == 201, r.text
    eid = r.json()["id"]
    try:
        notes = [n for n in await _notes(session, co, "emp") if str(n.entity_id) == eid]
        assert notes and {n.link for n in notes} == {f"/calendar?event={eid}"}

        for who, role in (("owner", "organiser"), ("emp", "invited"), ("lead", None)):
            one = await crm_client.get(f"{V}/calendar/events/{eid}", headers=co.h(who))
            assert one.status_code == 200, one.text
            assert one.json()["id"] == eid and one.json()["your_role"] == role, who
        gone = await crm_client.get(f"{V}/calendar/events/{uuid.uuid4()}", headers=co.h("owner"))
        assert gone.status_code == 404
    finally:
        await crm_client.delete(f"{V}/calendar/events/{eid}", headers=co.h("owner"))
