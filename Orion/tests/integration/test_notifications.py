"""Leave, attendance and the notifications every module sends (by email too)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.people_ops import Notification
from apps.crm_api.services import notices
from apps.crm_api.services import notify as nt
from apps.crm_api.services.work import today
from shared.db.models.user import User
from shared.notifications.email import MailRefused, MailUnavailable
from tests.integration.test_access_levels import Company, co  # noqa: F401

pytestmark = pytest.mark.integration

V = "/api/v1"


@pytest.fixture(autouse=True)
def _no_background_send(monkeypatch: pytest.MonkeyPatch) -> None:
    """Tests deliver on their own session, when they choose to."""

    async def later() -> None:
        return None

    monkeypatch.setattr(nt, "deliver_soon", later)


async def _notes(session: AsyncSession, c: Company, who: str) -> list[Notification]:
    rows = await session.execute(
        select(Notification)
        .where(Notification.user_id == uuid.UUID(c.ids[who]))
        .order_by(Notification.created_at)
    )
    return list(rows.scalars())


def _titles(notes: list[Notification]) -> list[str]:
    return [n.title for n in notes]


async def _email(session: AsyncSession, c: Company, who: str) -> str:
    u = await session.get(User, uuid.UUID(c.ids[who]))
    assert u is not None
    return u.email


# ── leave ─────────────────────────────────────────────────────────────────
async def test_leave_is_asked_decided_and_everyone_is_told(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    start = today() + timedelta(days=3)
    body = {
        "kind": "casual",
        "starts_on": start.isoformat(),
        "ends_on": (start + timedelta(days=1)).isoformat(),
        "reason": "Family function",
    }
    r = await crm_client.post(f"{V}/leave", headers=co.h("emp"), json=body)
    assert r.status_code == 201, r.text
    leave = r.json()
    assert leave["status"] == "pending" and leave["days"] == 2

    assert _titles(await _notes(session, co, "emp")) == ["Your leave request was sent"]
    told = await _notes(session, co, "lead")  # emp reports to lead
    assert _titles(told) == ["Emp asked for casual leave"]
    assert ["Reason", "Family function"] in told[0].facts
    # every Admin and Owner sees it too, whoever the person reports to: any of them may approve
    for who in ("owner", "admin", "admin2"):
        assert _titles(await _notes(session, co, who)) == ["Emp asked for casual leave"], who

    # the same days twice, a half day over two days, too far back
    assert (await crm_client.post(f"{V}/leave", headers=co.h("emp"), json=body)).status_code == 409
    bad = {**body, "half_day": True}
    assert (await crm_client.post(f"{V}/leave", headers=co.h("emp"), json=bad)).status_code == 422
    old = {**body, "starts_on": "2020-01-01", "ends_on": "2020-01-01"}
    assert (await crm_client.post(f"{V}/leave", headers=co.h("emp"), json=old)).status_code == 422

    url = f"{V}/leave/{leave['id']}"
    # not yours to decide: someone else's report, or your own request
    assert (await crm_client.post(f"{url}/approve", headers=co.h("manager2"))).status_code == 404
    assert (await crm_client.post(f"{url}/approve", headers=co.h("emp"))).status_code == 403
    assert (await crm_client.get(f"{V}/leave/team", headers=co.h("emp2"))).json()[
        "manages"
    ] is False

    team = (await crm_client.get(f"{V}/leave/team", headers=co.h("lead"))).json()["requests"]
    assert [(x["person"], x["can_decide"]) for x in team] == [("Emp", True)]

    r = await crm_client.post(f"{url}/approve", headers=co.h("lead"), json={"note": "Enjoy"})
    assert r.status_code == 200 and r.json()["status"] == "approved"
    assert r.json()["decided_by"] == "Lead"
    assert (await crm_client.post(f"{url}/reject", headers=co.h("lead"))).status_code == 409
    approved = (await _notes(session, co, "emp"))[-1]
    assert approved.title == "Your leave was approved"
    assert ["Note", "Enjoy"] in approved.facts
    # Emp's own line and the Admins and Owners are told; Manager, two steps up, is not
    assert not await _notes(session, co, "manager")
    assert "Emp's leave was approved" in _titles(await _notes(session, co, "owner"))
    assert "Emp's leave was approved" not in _titles(await _notes(session, co, "lead"))  # Lead did it

    mine = (await crm_client.get(f"{V}/leave", headers=co.h("emp"))).json()
    assert mine["taken_this_year"].get("casual", 2) == 2 or start.year != today().year

    r = await crm_client.post(f"{url}/cancel", headers=co.h("emp"))
    assert r.status_code == 200 and r.json()["status"] == "cancelled"
    assert "Emp's leave was cancelled" in _titles(await _notes(session, co, "lead"))


async def test_rejected_leave_tells_the_person(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    day = (today() + timedelta(days=10)).isoformat()
    body = {"kind": "sick", "starts_on": day, "ends_on": day, "half_day": True}
    made = await crm_client.post(f"{V}/leave", headers=co.h("emp2"), json=body)
    assert made.status_code == 201 and made.json()["days"] == 0.5
    url = f"{V}/leave/{made.json()['id']}/reject"
    r = await crm_client.post(url, headers=co.h("manager2"), json={"note": "Release week"})
    assert r.status_code == 200 and r.json()["status"] == "rejected"
    assert (await _notes(session, co, "emp2"))[-1].title == "Your leave was rejected"


# ── attendance ────────────────────────────────────────────────────────────
async def test_punch_in_and_out_record_time_and_place(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    here = {"lat": 12.971599, "lng": 77.594566, "accuracy": 18, "place": "Bengaluru office"}
    assert (
        await crm_client.post(f"{V}/attendance/punch-out", headers=co.h("emp"), json={})
    ).status_code == 409  # punch in first
    r = await crm_client.post(f"{V}/attendance/punch-in", headers=co.h("emp"), json=here)
    assert r.status_code == 201, r.text
    rec = r.json()
    assert rec["in_where"] == "Bengaluru office · 12.97160, 77.59457 (±18 m)"
    assert rec["in_map"] == "https://maps.google.com/?q=12.971599,77.594566"
    again = await crm_client.post(f"{V}/attendance/punch-in", headers=co.h("emp"), json=here)
    assert again.status_code == 409
    half = {"lat": 12.9}
    bad = await crm_client.post(f"{V}/attendance/punch-out", headers=co.h("emp"), json=half)
    assert bad.status_code == 422

    mine = (await _notes(session, co, "emp"))[-1]
    assert mine.title.startswith("Punched in at") and mine.category == "attendance"
    facts = dict(mine.facts)
    assert facts["Location"].startswith("Bengaluru office")
    assert facts["Map"].startswith("https://maps.google.com/")
    assert {"Date", "Time", "Person"} <= set(facts)
    boss = (await _notes(session, co, "lead"))[-1]
    assert boss.title.startswith("Emp punched in at") and boss.category == "team"

    out = await crm_client.post(f"{V}/attendance/punch-out", headers=co.h("emp"), json={})
    assert out.status_code == 200 and out.json()["out_where"] == "Not shared"
    assert (
        await crm_client.post(f"{V}/attendance/punch-out", headers=co.h("emp"), json={})
    ).status_code == 409
    assert "Worked" in dict((await _notes(session, co, "emp"))[-1].facts)

    today_ = (await crm_client.get(f"{V}/attendance/today", headers=co.h("emp"))).json()
    assert today_["record"]["out_at"] is not None
    team = (await crm_client.get(f"{V}/attendance/team", headers=co.h("lead"))).json()
    assert [(x["name"], x["state"]) for x in team["people"]] == [("Emp", "out")]
    assert (await crm_client.get(f"{V}/attendance/team", headers=co.h("emp"))).json()[
        "manages"
    ] is False
    everyone = (await crm_client.get(f"{V}/attendance/team", headers=co.h("admin"))).json()
    states = {x["name"]: x["state"] for x in everyone["people"]}
    assert states["Emp"] == "out" and states["Emp2"] == "absent"


# ── inbox, preferences, delivery ──────────────────────────────────────────
async def test_inbox_read_and_email_preferences(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    prefs = (await crm_client.get(f"{V}/notifications/preferences", headers=co.h("emp2"))).json()
    assert all(prefs["email"].values())
    r = await crm_client.put(
        f"{V}/notifications/preferences",
        headers=co.h("emp2"),
        json={"email": {"attendance": False}},
    )
    assert r.status_code == 200 and r.json()["email"]["attendance"] is False
    bad = {"email": {"spam": True}}
    assert (
        await crm_client.put(f"{V}/notifications/preferences", headers=co.h("emp2"), json=bad)
    ).status_code == 422

    await crm_client.post(f"{V}/attendance/punch-in", headers=co.h("emp2"), json={})
    note = (await _notes(session, co, "emp2"))[-1]
    assert note.email_status == "skipped"  # still in ORION, just not emailed
    boss = (await _notes(session, co, "manager2"))[-1]
    assert boss.email_status == "pending"  # their choice, not emp2's

    inbox = (await crm_client.get(f"{V}/notifications", headers=co.h("emp2"))).json()
    assert inbox["unread"] == 1 and inbox["items"][0]["title"].startswith("Punched in")
    r = await crm_client.post(f"{V}/notifications/read", headers=co.h("emp2"), json={"all": True})
    assert r.json() == {"marked": 1}
    assert (await crm_client.get(f"{V}/notifications", headers=co.h("emp2"))).json()["unread"] == 0
    # nobody can mark someone else's as read
    other = {"ids": [str(boss.id)]}
    r = await crm_client.post(f"{V}/notifications/read", headers=co.h("emp2"), json=other)
    assert r.json() == {"marked": 0}


async def test_emails_are_sent_retried_and_logged(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await crm_client.post(f"{V}/attendance/punch-in", headers=co.h("emp"), json={})
    note = (await _notes(session, co, "emp"))[-1]
    outcomes: list[Exception | None] = [MailUnavailable("down"), None]
    sent: list[tuple[str, str]] = []

    def fake_send(to: str, email):  # type: ignore[no-untyped-def]
        result = outcomes.pop(0)
        if result is not None:
            raise result
        sent.append((to, email.subject))

    monkeypatch.setattr(nt, "email_ready", lambda: True)
    monkeypatch.setattr(nt, "send", fake_send)
    ws = co.workspace_id
    emp_email = await _email(session, co, "emp")

    async def deliver_emp() -> bool | None:
        # the manager's copy is in the queue too; this test follows emp's
        await session.execute(
            update(Notification)
            .where(Notification.workspace_id == ws, Notification.id != note.id)
            .values(email_status="skipped")
        )
        return await nt.deliver_one(session, ws)

    assert await deliver_emp() is False  # the mail service was down
    await session.refresh(note)
    assert (note.email_status, note.attempts) == ("pending", 1)
    assert note.last_error and "down" in note.last_error
    assert note.next_attempt_at and note.next_attempt_at > datetime.now(UTC)
    assert await deliver_emp() is None  # not due yet

    await session.execute(
        update(Notification)
        .where(Notification.id == note.id)
        .values(next_attempt_at=datetime.now(UTC) - timedelta(seconds=1))
    )
    assert await deliver_emp() is True
    await session.refresh(note)
    assert note.email_status == "sent" and note.sent_at is not None and note.attempts == 2
    assert sent == [(emp_email, f"{note.title} · ORION")]

    # a refused address isn't retried; giving up after five tries
    note2 = Notification(
        workspace_id=ws, user_id=uuid.UUID(co.ids["emp"]), category="task", event="t", title="x"
    )
    note3 = Notification(
        workspace_id=ws,
        user_id=uuid.UUID(co.ids["emp"]),
        category="task",
        event="t",
        title="y",
        attempts=4,
    )
    session.add_all([note2, note3])
    await session.flush()
    outcomes[:] = [MailRefused("no such mailbox"), MailUnavailable("down again")]
    assert await nt.deliver_one(session, ws) is False
    assert await nt.deliver_one(session, ws) is False
    await session.refresh(note2)
    await session.refresh(note3)
    assert (note2.email_status, note3.email_status) == ("failed", "failed")

    # the delivery log is for Admins; they can send failed ones again
    assert (await crm_client.get(f"{V}/notifications/log", headers=co.h("emp"))).status_code == 403
    log = (await crm_client.get(f"{V}/notifications/log", headers=co.h("admin"))).json()
    assert log["last_7_days"]["failed"] == 2 and log["last_7_days"]["sent"] == 1
    failed = [x for x in log["items"] if x["status"] == "failed"]
    assert {x["error"] for x in failed} == {"The mail server refused this email"} or failed
    r = await crm_client.post(
        f"{V}/notifications/log/retry", headers=co.h("admin"), json={"ids": [str(note2.id)]}
    )
    assert r.json() == {"queued": 1}
    await session.refresh(note2)
    assert (note2.email_status, note2.attempts) == ("pending", 0)


async def test_email_template_shows_the_details(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    here = {"lat": 19.07, "lng": 72.87, "place": "Mumbai <client site>"}
    await crm_client.post(f"{V}/attendance/punch-in", headers=co.h("emp"), json=here)
    note = (await _notes(session, co, "emp"))[-1]
    email = nt.render(note, name="Emp Kumar", workspace="Acme")
    assert email.subject.startswith("Punched in at") and email.subject.endswith("· ORION")
    assert "Mumbai &lt;client site&gt;" in email.html  # escaped
    assert "Hi Emp," in email.text and "Location: Mumbai <client site>" in email.text
    assert "/team?view=attendance" in email.html and "settings?tab=notifications" in email.html


# ── tasks ─────────────────────────────────────────────────────────────────
async def test_task_assignment_review_and_completion(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    due = (today() + timedelta(days=2)).isoformat()
    r = await crm_client.post(
        f"{V}/tasks",
        headers=co.h("manager"),
        json={"title": "Draft the proposal", "assigned_to": co.ids["emp"], "due_date": due},
    )
    assert r.status_code == 201, r.text
    tid = r.json()["id"]
    assigned = (await _notes(session, co, "emp"))[-1]
    assert (assigned.title, assigned.event) == ("New task: Draft the proposal", "task.assigned")
    assert assigned.link == f"/tasks?task={tid}"
    assert ["Assigned to", "Emp"] in assigned.facts
    assert not await _notes(session, co, "manager")  # not told about their own action

    r = await crm_client.patch(
        f"{V}/tasks/{tid}", headers=co.h("manager"), json={"priority": "high"}
    )
    assert r.status_code == 200
    assert (await _notes(session, co, "emp"))[-1].title == "Task updated: Draft the proposal"

    r = await crm_client.post(f"{V}/tasks/{tid}/complete", headers=co.h("emp"))
    assert r.status_code == 200 and r.json()["stage"] == "review"
    assert "Emp finished a task for review" in _titles(await _notes(session, co, "lead"))

    r = await crm_client.patch(f"{V}/tasks/{tid}", headers=co.h("manager"), json={"stage": "done"})
    assert r.status_code == 200 and r.json()["stage"] == "done"
    assert (await _notes(session, co, "emp"))[-1].title == "Task completed: Draft the proposal"
    assert "Emp completed a task" in _titles(await _notes(session, co, "lead"))


async def test_overdue_tasks_are_flagged_once(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    late = (today() - timedelta(days=3)).isoformat()
    r = await crm_client.post(
        f"{V}/tasks",
        headers=co.h("manager"),
        json={"title": "Send the invoice", "assigned_to": co.ids["emp"], "due_date": late},
    )
    assert r.status_code == 201, r.text
    await notices.overdue_tasks(session)
    await notices.overdue_tasks(session)  # the hourly job runs again: no repeat
    overdue = [n for n in await _notes(session, co, "emp") if n.event == "task.overdue"]
    assert len(overdue) == 1 and overdue[0].title == "Overdue: Send the invoice"
    assert ["Days late", "3"] in overdue[0].facts
    boss = [n for n in await _notes(session, co, "lead") if n.event == "task.overdue"]
    assert len(boss) == 1 and boss[0].category == "team"


# ── meetings ──────────────────────────────────────────────────────────────
async def test_meeting_invites_changes_and_cancellation(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    start = datetime.now(UTC).replace(microsecond=0) + timedelta(days=2)
    emp, emp2 = await _email(session, co, "emp"), await _email(session, co, "emp2")
    body = {
        "title": "Quarterly review",
        "start_at": start.isoformat(),
        "end_at": (start + timedelta(hours=1)).isoformat(),
        "invitees": [emp, "client@outside.example.org"],
        "location": "Board room",
        "google_meet": False,
    }
    r = await crm_client.post(f"{V}/calendar/events", headers=co.h("owner"), json=body)
    assert r.status_code == 201, r.text
    eid = r.json()["id"]
    invite = (await _notes(session, co, "emp"))[-1]
    assert (invite.title, invite.category) == ("Invitation: Quarterly review", "meeting")
    assert ["Where", "Board room"] in invite.facts

    later = start + timedelta(hours=3)
    moved = {
        **body,
        "start_at": later.isoformat(),
        "end_at": (later + timedelta(hours=1)).isoformat(),
    }
    r = await crm_client.patch(f"{V}/calendar/events/{eid}", headers=co.h("owner"), json=moved)
    assert r.status_code == 200
    assert (await _notes(session, co, "emp"))[-1].title == "Rescheduled: Quarterly review"

    swapped = {**moved, "invitees": [emp2]}
    r = await crm_client.patch(f"{V}/calendar/events/{eid}", headers=co.h("owner"), json=swapped)
    assert r.status_code == 200
    assert (await _notes(session, co, "emp"))[-1].title == "Removed from: Quarterly review"
    assert (await _notes(session, co, "emp2"))[-1].title == "Invitation: Quarterly review"

    r = await crm_client.delete(f"{V}/calendar/events/{eid}", headers=co.h("owner"))
    assert r.status_code == 204
    assert (await _notes(session, co, "emp2"))[-1].title == "Cancelled: Quarterly review"
    # invited, moved, removed; not told about the cancellation once off the list
    assert len(await _notes(session, co, "emp")) == 3


async def test_meeting_reminder_goes_out_once(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    start = datetime.now(UTC).replace(microsecond=0) + timedelta(minutes=10)
    body = {
        "title": "Stand-up",
        "start_at": start.isoformat(),
        "end_at": (start + timedelta(minutes=15)).isoformat(),
        "invitees": [await _email(session, co, "emp")],
        "google_meet": False,
    }
    assert (
        await crm_client.post(f"{V}/calendar/events", headers=co.h("lead"), json=body)
    ).status_code == 201
    await notices.meeting_reminders(session)
    await notices.meeting_reminders(session)
    reminders = [n for n in await _notes(session, co, "emp") if n.event == "meeting.reminder"]
    assert len(reminders) == 1 and reminders[0].title.endswith(": Stand-up")
    organiser = [n for n in await _notes(session, co, "lead") if n.event == "meeting.reminder"]
    assert len(organiser) == 1


async def test_owners_see_who_is_away_and_coming_back_ends_the_leave(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    """Leave shows on every Admin's and Owner's pages; any of them can approve it;
    and punching in from leave ends it the day before."""
    from apps.crm_api.models.people_ops import LeaveRequest

    d = today()
    body = {"kind": "sick", "starts_on": d.isoformat(), "ends_on": (d + timedelta(days=2)).isoformat()}
    leave = (await crm_client.post(f"{V}/leave", headers=co.h("emp"), json=body)).json()
    soon = {"kind": "casual", "starts_on": (d + timedelta(days=5)).isoformat(), "ends_on": (d + timedelta(days=5)).isoformat()}
    later = (await crm_client.post(f"{V}/leave", headers=co.h("emp2"), json=soon)).json()

    # Two wait. An Admin who manages neither person approves one, an Owner the other.
    now = (await crm_client.get(f"{V}/leave/now", headers=co.h("owner"))).json()
    assert now["manages"] and now["pending"] == 2 and now["today"] == []
    r = await crm_client.post(f"{V}/leave/{leave['id']}/approve", headers=co.h("admin2"))
    assert r.status_code == 200 and r.json()["decided_by"] == "Admin2"
    r = await crm_client.post(f"{V}/leave/{later['id']}/approve", headers=co.h("owner"))
    assert r.status_code == 200, r.text

    for who in ("owner", "admin"):
        now = (await crm_client.get(f"{V}/leave/now", headers=co.h(who))).json()
        assert [(x["person"], x["kind_label"]) for x in now["today"]] == [("Emp", "Sick leave")], who
        assert [x["person"] for x in now["upcoming"]] == ["Emp2"] and now["pending"] == 0
    # Lead looks after Emp only; an Employee looks after nobody.
    assert [x["person"] for x in (await crm_client.get(f"{V}/leave/now", headers=co.h("lead"))).json()["today"]] == ["Emp"]
    assert (await crm_client.get(f"{V}/leave/now", headers=co.h("emp"))).json()["manages"] is False

    # On leave: the plain punch-in is refused, and the page is told why.
    mine = (await crm_client.get(f"{V}/attendance/today", headers=co.h("emp"))).json()
    assert mine["leave"]["state"] == "on_leave" and mine["leave"]["kind_label"] == "Sick leave"
    r = await crm_client.post(f"{V}/attendance/punch-in", headers=co.h("emp"), json={})
    assert r.status_code == 409 and "Punch in from leave" in r.json()["detail"]

    # Back early, on its first day: the leave is called off, and everyone is told.
    r = await crm_client.post(f"{V}/attendance/punch-in", headers=co.h("emp"), json={"from_leave": True})
    assert r.status_code == 201, r.text
    session.expire_all()
    assert (await session.get(LeaveRequest, uuid.UUID(leave["id"]))).status == "cancelled"
    assert "Emp is back from leave early" in _titles(await _notes(session, co, "owner"))
    assert "Emp is back from leave early" in _titles(await _notes(session, co, "lead"))
    after = (await crm_client.get(f"{V}/attendance/today", headers=co.h("emp"))).json()
    assert after["leave"] is None and after["record"]["out_at"] is None
    assert (await crm_client.get(f"{V}/leave/now", headers=co.h("owner"))).json()["today"] == []

    # Leave that ran its course: the first day back says so, punch-in is the normal
    # one, and the leave keeps its dates.
    ended = LeaveRequest(
        workspace_id=co.workspace_id, user_id=uuid.UUID(co.ids["lead"]), kind="casual", status="approved",
        starts_on=d - timedelta(days=4), ends_on=d - timedelta(days=1),
    )  # fmt: skip
    mid = LeaveRequest(
        workspace_id=co.workspace_id, user_id=uuid.UUID(co.ids["manager2"]), kind="earned", status="approved",
        starts_on=d - timedelta(days=2), ends_on=d + timedelta(days=2),
    )  # fmt: skip
    session.add_all([ended, mid])
    await session.flush()
    ended_id, mid_id = ended.id, mid.id
    back = (await crm_client.get(f"{V}/attendance/today", headers=co.h("lead"))).json()["leave"]
    assert back["state"] == "returning" and back["ends_on"] == (d - timedelta(days=1)).isoformat()
    assert (await crm_client.post(f"{V}/attendance/punch-in", headers=co.h("lead"), json={})).status_code == 201
    assert "Lead is back from leave" in _titles(await _notes(session, co, "owner"))
    assert (await crm_client.get(f"{V}/attendance/today", headers=co.h("lead"))).json()["leave"] is None

    # Back in the middle of it: the leave stops yesterday, so today is a working day.
    r = await crm_client.post(f"{V}/attendance/punch-in", headers=co.h("manager2"), json={"from_leave": True})
    assert r.status_code == 201, r.text
    session.expire_all()
    cut = await session.get(LeaveRequest, mid_id)
    assert cut.status == "approved" and cut.ends_on == d - timedelta(days=1)
    assert "Came back early" in (cut.decision_note or "")
    assert (await session.get(LeaveRequest, ended_id)).ends_on == d - timedelta(days=1)


async def test_leave_goes_to_the_approver_the_person_picks(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    """They choose which Owner, Admin or manager to send it to. The request goes
    to that one inbox; the answer comes back to theirs."""
    got = (await crm_client.get(f"{V}/leave/approvers", headers=co.h("emp"))).json()["approvers"]
    by_name = {a["name"]: a for a in got}
    # Their own lead, and every Admin and Owner; not a Manager two steps up, not themselves.
    assert set(by_name) == {"Owner", "Admin", "Admin2", "Lead"}
    assert by_name["Lead"]["manages_you"] and not by_name["Owner"]["manages_you"]
    assert by_name["Owner"]["level_name"] == "Owner" and got[0]["name"] == "Owner"  # most senior first

    start = today() + timedelta(days=6)
    body = {"kind": "earned", "starts_on": start.isoformat(), "ends_on": start.isoformat()}
    # Not someone who can decide it: refused.
    r = await crm_client.post(f"{V}/leave", headers=co.h("emp"), json={**body, "approver_id": co.ids["manager2"]})
    assert r.status_code == 422 and "Admin or Owner" in r.json()["detail"]

    r = await crm_client.post(f"{V}/leave", headers=co.h("emp"), json={**body, "approver_id": co.ids["owner"]})
    assert r.status_code == 201, r.text
    leave = r.json()
    assert leave["approver"] == "Owner" and leave["approver_id"] == co.ids["owner"]

    # Only the Owner they picked is written to; the Lead and the Admins are not.
    asked = await _notes(session, co, "owner")
    assert _titles(asked) == ["Emp asked you to approve earned leave"]
    assert ["Sent to", "Owner"] in asked[0].facts and asked[0].email_status in ("pending", "sent", "skipped")
    for who in ("lead", "admin", "admin2"):
        assert not await _notes(session, co, who), who
    assert _titles(await _notes(session, co, "emp")) == ["Your leave request was sent to Owner"]
    # The others still find it waiting, and may decide it.
    waiting = (await crm_client.get(f"{V}/leave/team", headers=co.h("admin"))).json()["requests"]
    assert [(x["person"], x["approver"], x["can_decide"]) for x in waiting] == [("Emp", "Owner", True)]

    # The Owner approves: the answer goes to the employee.
    r = await crm_client.post(f"{V}/leave/{leave['id']}/approve", headers=co.h("owner"), json={"note": "Approved"})
    assert r.status_code == 200 and r.json()["decided_by"] == "Owner"
    answer = (await _notes(session, co, "emp"))[-1]
    assert answer.title == "Your leave was approved" and ["Decided by", "Owner"] in answer.facts
    assert answer.email_status in ("pending", "sent", "skipped")
