"""Meeting attendance: ORION's Join button, live counts, statuses and history."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.calendar_event import CalendarEvent
from apps.crm_api.models.meeting_attendance import MeetingAttendance, MeetingAttendanceLog
from apps.crm_api.services import notify as nt
from shared.db.models.user import User
from tests.integration.test_access_levels import Company, co  # noqa: F401

pytestmark = pytest.mark.integration

M = "/api/v1/meetings"


@pytest.fixture(autouse=True)
def _no_background_send(monkeypatch: pytest.MonkeyPatch) -> None:
    async def later() -> None:
        return None

    monkeypatch.setattr(nt, "deliver_soon", later)


async def _email(session: AsyncSession, c: Company, who: str) -> str:
    u = await session.get(User, uuid.UUID(c.ids[who]))
    assert u is not None
    return u.email


async def _meeting(
    crm: AsyncClient, session: AsyncSession, c: Company, *, starts_in: timedelta, minutes: int = 60
) -> str:
    """A meeting the Owner organises, with Emp and Emp2 invited."""
    start = datetime.now(UTC).replace(microsecond=0) + starts_in
    body = {
        "title": "Weekly sync",
        "start_at": start.isoformat(),
        "end_at": (start + timedelta(minutes=minutes)).isoformat(),
        "invitees": [await _email(session, c, "emp"), await _email(session, c, "emp2")],
        "google_meet": False,
        "location": "https://meet.example.com/abc",
    }
    r = await crm.post("/api/v1/calendar/events", headers=c.h("owner"), json=body)
    assert r.status_code == 201, r.text
    return str(r.json()["id"])


async def _row(session: AsyncSession, c: Company, who: str, eid: str) -> MeetingAttendance:
    row = (
        await session.execute(
            select(MeetingAttendance).where(
                MeetingAttendance.event_id == uuid.UUID(eid),
                MeetingAttendance.user_id == uuid.UUID(c.ids[who]),
            )
        )
    ).scalar_one()
    await session.refresh(row)
    return row


async def _detail(crm: AsyncClient, c: Company, eid: str, who: str = "owner") -> dict:
    r = await crm.get(f"{M}/{eid}/attendance", headers=c.h(who))
    assert r.status_code == 200, r.text
    return r.json()


def _status(detail: dict) -> dict[str, str]:
    return {x["name"]: x["status"] for x in detail["participants"]}


async def test_join_leave_and_live_counts(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    eid = await _meeting(crm_client, session, co, starts_in=timedelta(minutes=-5))

    before = await _detail(crm_client, co, eid)
    assert before["state"] == "live"
    assert before["counts"] == {
        "invited": 3,  # Emp, Emp2 and the organiser
        "joined": 0,
        "active": 0,
        "left": 0,
        "not_joined": 0,
        "waiting": 3,
    }

    r = await crm_client.post(f"{M}/{eid}/join", headers=co.h("emp"))
    assert r.status_code == 200, r.text
    assert r.json()["in_meeting"] is True
    # someone who wasn't invited can't be counted in
    no = await crm_client.post(f"{M}/{eid}/join", headers=co.h("manager2"))
    assert no.status_code == 403

    live = await _detail(crm_client, co, eid)
    assert (live["counts"]["joined"], live["counts"]["active"]) == (1, 1)
    assert _status(live) == {"Emp": "joined", "Emp2": "invited", "Owner": "invited"}
    me = (await crm_client.get(f"{M}/me/active", headers=co.h("emp"))).json()["active"]
    assert me["event_id"] == eid and me["in_meeting"] is True

    # half a minute in the call is counted
    await session.execute(
        update(MeetingAttendance)
        .where(MeetingAttendance.event_id == uuid.UUID(eid))
        .values(last_seen_at=datetime.now(UTC) - timedelta(seconds=30))
    )
    assert (await crm_client.post(f"{M}/{eid}/heartbeat", headers=co.h("emp"))).status_code == 200
    assert 28 <= (await _row(session, co, "emp", eid)).seconds <= 35

    r = await crm_client.post(f"{M}/{eid}/leave", headers=co.h("emp"))
    assert r.json()["in_meeting"] is False
    after = await _detail(crm_client, co, eid)
    assert (after["counts"]["joined"], after["counts"]["active"], after["counts"]["left"]) == (
        1,
        0,
        1,
    )
    assert _status(after)["Emp"] == "left"
    assert (await crm_client.get(f"{M}/me/active", headers=co.h("emp"))).json()["active"] is None

    # back again: still one person, two joins
    await crm_client.post(f"{M}/{eid}/join", headers=co.h("emp"))
    row = await _row(session, co, "emp", eid)
    assert (row.join_count, row.left_at) == (2, None)
    kinds = [x["kind"] for x in (await _detail(crm_client, co, eid))["history"]]
    assert kinds == ["join", "leave", "join"]


async def test_silence_means_left_and_missed_meetings_count(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    eid = await _meeting(crm_client, session, co, starts_in=timedelta(minutes=-10))
    await crm_client.post(f"{M}/{eid}/join", headers=co.h("emp"))
    await crm_client.post(f"{M}/{eid}/join", headers=co.h("owner"))
    # Emp closed the laptop: no heartbeat for three minutes
    quiet = datetime.now(UTC) - timedelta(minutes=3)
    await session.execute(
        update(MeetingAttendance)
        .where(MeetingAttendance.user_id == uuid.UUID(co.ids["emp"]))
        .values(last_seen_at=quiet, first_joined_at=quiet)
    )
    await session.execute(
        update(MeetingAttendanceLog)
        .where(MeetingAttendanceLog.user_id == uuid.UUID(co.ids["emp"]))
        .values(at=quiet)
    )
    detail = await _detail(crm_client, co, eid)
    assert _status(detail)["Emp"] == "left" and _status(detail)["Owner"] == "joined"
    assert detail["counts"]["active"] == 1
    assert [x["kind"] for x in detail["history"] if x["name"] == "Emp"] == ["join", "timeout"]

    async def planned_end(at: datetime) -> None:
        await session.execute(
            update(CalendarEvent).where(CalendarEvent.id == uuid.UUID(eid)).values(end_at=at)
        )
        await session.execute(
            update(MeetingAttendance)
            .where(MeetingAttendance.event_id == uuid.UUID(eid))
            .values(end_at=at)
        )
        session.expire_all()

    # the planned end passes while Owner is still in: it is running over, so Owner
    # is still counted and the meeting is still live; Emp2 never joined
    await planned_end(datetime.now(UTC) - timedelta(minutes=1))
    running = await _detail(crm_client, co, eid)
    assert running["state"] == "live"
    assert _status(running) == {"Emp": "left", "Owner": "joined", "Emp2": "not_joined"}
    assert running["counts"]["active"] == 1

    # long after the planned end (past the 4-hour allowance) everyone has left
    await planned_end(datetime.now(UTC) - timedelta(hours=5))
    ended = await _detail(crm_client, co, eid)
    assert ended["state"] == "ended"
    assert _status(ended) == {"Emp": "left", "Owner": "left", "Emp2": "not_joined"}
    assert ended["counts"]["not_joined"] == 1 and ended["counts"]["active"] == 0
    late = await crm_client.post(f"{M}/{eid}/join", headers=co.h("emp2"))
    assert late.status_code == 409  # can't join once it's long over

    people = (await crm_client.get(f"{M}/attendance/people", headers=co.h("owner"))).json()
    by = {x["name"]: x for x in people["people"]}
    assert (by["Emp"]["invited"], by["Emp"]["joined"], by["Emp"]["rate"]) == (1, 1, 100)
    assert (by["Emp2"]["invited"], by["Emp2"]["missed"], by["Emp2"]["rate"]) == (1, 1, 0)
    assert by["Manager"]["rate"] is None  # invited to nothing

    listed = (await crm_client.get(f"{M}/attendance", headers=co.h("owner"))).json()["meetings"]
    mine = next(m for m in listed if m["id"] == eid)
    assert mine["counts"]["joined"] == 2 and mine["state"] == "ended"


async def test_too_early_and_history_survives_deletion(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    later = await _meeting(crm_client, session, co, starts_in=timedelta(hours=3))
    r = await crm_client.post(f"{M}/{later}/join", headers=co.h("emp"))
    assert r.status_code == 409

    soon = await _meeting(crm_client, session, co, starts_in=timedelta(minutes=10))
    assert (await crm_client.post(f"{M}/{soon}/join", headers=co.h("emp"))).status_code == 200
    r = await crm_client.delete(f"/api/v1/calendar/events/{soon}", headers=co.h("owner"))
    assert r.status_code == 204
    kept = (
        await session.execute(
            select(MeetingAttendance).where(
                MeetingAttendance.user_id == uuid.UUID(co.ids["emp"]),
                MeetingAttendance.title == "Weekly sync",
            )
        )
    ).scalar_one()
    assert kept.event_id is None and kept.first_joined_at is not None
    logs = (
        await session.execute(
            select(MeetingAttendanceLog).where(MeetingAttendanceLog.attendance_id == kept.id)
        )
    ).scalars()
    assert [x.kind for x in logs] == ["join"]


async def test_only_managers_and_up_see_attendance(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    eid = await _meeting(crm_client, session, co, starts_in=timedelta(minutes=-5))
    await crm_client.post(f"{M}/{eid}/join", headers=co.h("emp"))
    await crm_client.post(f"{M}/{eid}/join", headers=co.h("emp2"))
    for who in ("emp", "lead"):
        assert (await crm_client.get(f"{M}/attendance", headers=co.h(who))).status_code == 403
        assert (await crm_client.get(f"{M}/{eid}/attendance", headers=co.h(who))).status_code == 403

    # Manager2 manages Emp2 only: sees this meeting, but just Emp2's attendance
    d = await _detail(crm_client, co, eid, "manager2")
    assert _status(d) == {"Emp2": "joined"}
    assert d["counts"]["invited"] == 1 and {x["name"] for x in d["history"]} == {"Emp2"}
    people = (await crm_client.get(f"{M}/attendance/people", headers=co.h("manager2"))).json()
    assert {x["name"] for x in people["people"]} == {"Emp2", "Manager2"}
    # Admins see everyone
    assert len(_status(await _detail(crm_client, co, eid, "admin"))) == 3


async def test_time_keeps_counting_when_a_meeting_runs_over(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    """Planned to end at 10:00, still going at 10:20: the leave time is 10:20, not 10:00."""
    eid = await _meeting(crm_client, session, co, starts_in=timedelta(minutes=-50))
    assert (await crm_client.post(f"{M}/{eid}/join", headers=co.h("emp"))).status_code == 200
    planned = datetime.now(UTC) - timedelta(minutes=20)
    await session.execute(
        update(CalendarEvent).where(CalendarEvent.id == uuid.UUID(eid)).values(end_at=planned)
    )
    await session.execute(
        update(MeetingAttendance)
        .where(MeetingAttendance.event_id == uuid.UUID(eid))
        .values(end_at=planned)
    )
    session.expire_all()
    # Any ORION page asks "am I in a meeting?": that must not end it at the planned time.
    me = await crm_client.get(f"{M}/me/active", headers=co.h("emp"))
    assert me.status_code == 200 and me.json()["active"] is not None
    beat = await crm_client.post(f"{M}/{eid}/heartbeat", headers=co.h("emp"))
    assert beat.status_code == 200 and beat.json()["in_meeting"] is True  # still in, 20 min over
    left = await crm_client.post(f"{M}/{eid}/leave", headers=co.h("emp"))
    assert left.status_code == 200
    row = (
        await session.execute(
            select(MeetingAttendance).where(MeetingAttendance.event_id == uuid.UUID(eid))
        )
    ).scalar_one()
    await session.refresh(row)
    assert row.left_at is not None and row.left_at > planned + timedelta(minutes=19)


async def test_the_email_join_link_counts_the_join(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    """Joining from the email's Join link counts, with no sign-in, for that person only."""
    from apps.crm_api.services import meeting_links

    eid = await _meeting(crm_client, session, co, starts_in=timedelta(minutes=-5))
    e = await session.get(CalendarEvent, uuid.UUID(eid))
    assert e is not None
    e.meet_url = "https://meet.example.com/abc"
    await session.flush()
    emp = uuid.UUID(co.ids["emp"])
    token = meeting_links.join_token(
        event_id=e.id, user_id=emp, workspace_id=e.workspace_id, end_at=e.end_at
    )

    joined = await crm_client.post(f"{M}/{eid}/link/join", params={"t": token})
    assert joined.status_code == 200, joined.text
    assert joined.json()["counted"] is True and joined.json()["url"] == e.meet_url
    detail = await _detail(crm_client, co, eid)
    assert _status(detail)["Emp"] == "joined"

    assert (
        await crm_client.post(f"{M}/{eid}/link/heartbeat", params={"t": token})
    ).status_code == 200
    gone = await crm_client.post(f"{M}/{eid}/link/leave", params={"t": token})
    assert gone.status_code == 200 and gone.json()["in_meeting"] is False

    # a link made for another meeting, or tampered with, counts nothing
    other = await _meeting(crm_client, session, co, starts_in=timedelta(minutes=-5))
    assert (await crm_client.post(f"{M}/{other}/link/join", params={"t": token})).status_code == 401
    assert (
        await crm_client.post(f"{M}/{eid}/link/join", params={"t": token[:-4] + "abcd"})
    ).status_code == 401


async def test_the_email_join_link_replaces_the_raw_link(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    """The Join link in the email and in its calendar invite is the person's tracked link."""
    from apps.crm_api.models.people_ops import Notification
    from apps.crm_api.services import notify as nt
    from shared.notifications.ics import meeting_ics

    eid = await _meeting(crm_client, session, co, starts_in=timedelta(hours=2))
    e = await session.get(CalendarEvent, uuid.UUID(eid))
    assert e is not None
    e.meet_url = "https://meet.example.com/abc"
    n = (
        (
            await session.execute(
                select(Notification).where(
                    Notification.entity_id == e.id, Notification.user_id == uuid.UUID(co.ids["emp"])
                )
            )
        )
        .scalars()
        .first()
    )
    assert n is not None
    # the invitation as it is queued for a meeting with a video link
    n.facts = [*n.facts, ["Join", e.meet_url]]
    n.calendar_method = "REQUEST"
    n.calendar_ics = meeting_ics(
        event_id=e.id,
        method="REQUEST",
        title=e.title,
        start_at=e.start_at,
        end_at=e.end_at,
        organiser_name="Owner",
        organiser_email="owner@example.com",
        attendees=[],
        join_url=e.meet_url,
    )
    await session.flush()
    link = await nt._join_url_for(session, n)
    assert link and f"/meet/{eid}#t=" in link
    email = nt.render(n, name="Emp", workspace="Acme", join_url=link)
    assert link in email.text and e.meet_url not in email.text
    assert email.calendar is not None
    flat = email.calendar[1].replace("\r\n ", "")
    assert link in flat and e.meet_url not in flat


async def test_owners_and_admins_join_any_meeting_without_an_invite(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    # A Manager's meeting with only Emp invited: the Owner and Admin aren't on it.
    start = datetime.now(UTC).replace(microsecond=0) - timedelta(minutes=5)
    r = await crm_client.post(
        "/api/v1/calendar/events",
        headers=co.h("manager"),
        json={
            "title": "Pipeline review",
            "start_at": start.isoformat(),
            "end_at": (start + timedelta(minutes=60)).isoformat(),
            "invitees": [await _email(session, co, "emp")],
            "google_meet": False,
            "location": "https://meet.example.com/xyz",
        },
    )
    assert r.status_code == 201, r.text
    eid = str(r.json()["id"])

    for who in ("owner", "admin"):
        r = await crm_client.post(f"{M}/{eid}/join", headers=co.h(who))
        assert r.status_code == 200, (who, r.text)
        assert r.json()["in_meeting"] is True
    # below Admin, an invite is still needed
    assert (await crm_client.post(f"{M}/{eid}/join", headers=co.h("manager2"))).status_code == 403

    live = await _detail(crm_client, co, eid, who="manager")
    assert _status(live)["Owner"] == "joined"
    assert _status(live)["Admin"] == "joined"
    assert live["counts"]["active"] == 2


async def test_someone_invited_is_offered_the_meeting_as_it_starts(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    c = crm_client
    async def linked(starts_in: timedelta) -> str:
        eid = await _meeting(c, session, co, starts_in=starts_in)
        e = await session.get(CalendarEvent, uuid.UUID(eid))
        e.meet_url = "https://meet.example.com/abc"
        await session.commit()
        return eid

    later = await linked(timedelta(minutes=30))
    assert (await c.get(f"{M}/me/active", headers=co.h("emp"))).json() == {"active": None, "next": None}  # not yet
    await _meeting(c, session, co, starts_in=timedelta(minutes=1))  # no video link: nothing to be taken into
    assert (await c.get(f"{M}/me/active", headers=co.h("emp"))).json()["next"] is None

    soon = await linked(timedelta(minutes=3))
    offered = (await c.get(f"{M}/me/active", headers=co.h("emp"))).json()["next"]
    assert offered["event_id"] == soon and offered["title"] == "Weekly sync" and offered["live"] is False
    # The organiser is offered it too. Someone who wasn't invited isn't, whatever their level.
    assert (await c.get(f"{M}/me/active", headers=co.h("owner"))).json()["next"]["event_id"] == soon
    for who in ("lead", "manager", "admin"):
        assert (await c.get(f"{M}/me/active", headers=co.h(who))).json()["next"] is None, who

    # One press takes them in. Once in, or having left, they aren't offered it again.
    r = await c.post(f"{M}/{soon}/join", headers=co.h("emp"))
    assert r.status_code == 200 and r.json()["url"] == "https://meet.example.com/abc"
    now = (await c.get(f"{M}/me/active", headers=co.h("emp"))).json()
    assert now["active"]["event_id"] == soon and now["next"] is None
    assert (await c.post(f"{M}/{soon}/leave", headers=co.h("emp"))).status_code == 200
    assert (await c.get(f"{M}/me/active", headers=co.h("emp"))).json() == {"active": None, "next": None}
    assert (await c.get(f"{M}/me/active", headers=co.h("emp2"))).json()["next"]["event_id"] == soon  # the other invitee still is
    assert later != soon
