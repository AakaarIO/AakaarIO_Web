"""Teams and Sync-up rooms, end to end against PostgreSQL.

Proves the access rules hold at the API: who can change a team, who sees a
room and its meetings (also on the calendar), that invitees never leave the
room, and that nothing crosses workspaces.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.calendar_event import CalendarEvent
from shared.auth_rbac.permissions import sync_catalog
from shared.auth_rbac.repository import PermissionRepository, RoleRepository
from shared.auth_rbac.service import AuthService
from shared.auth_rbac.tokens import create_access_token
from shared.db.models.workspace import Workspace

pytestmark = pytest.mark.integration

ALL = (
    "teams:read",
    "teams:write",
    "syncup:read",
    "syncup:write",
    "tasks:read",
    "tasks:write",
    "workspace:admin",
)
STAFF = ("teams:read", "syncup:read", "syncup:write", "tasks:read")


async def _person(
    session: AsyncSession, ws: Workspace, email: str, name: str, codes: tuple[str, ...]
) -> tuple[str, dict[str, str]]:
    """(user id, auth headers). The id is a plain string: a route that rolls back
    (a 409) expires ORM objects in the shared test session."""
    await sync_catalog(session)
    user = await AuthService(session, ws.id).register_user(
        email=email, full_name=name, password="correct-horse-battery"
    )
    roles, perms = RoleRepository(session, ws.id), PermissionRepository(session)
    role = await roles.create(name=f"role-{email}", description="test")
    for code in codes:
        resource, _, action = code.partition(":")
        perm = await perms.get_by_code(resource=resource, action=action)
        assert perm is not None, code
        await roles.grant_permission(role_id=role.id, permission_id=perm.id)
    await roles.assign_to_user(user_id=user.id, role_id=role.id)
    token = create_access_token(user_id=user.id, workspace_id=ws.id)
    return str(user.id), {"Authorization": f"Bearer {token}"}


@pytest.fixture
async def people(session: AsyncSession, workspace: Workspace, other_workspace: Workspace) -> dict:
    return {
        "admin": await _person(session, workspace, "admin@acme.example.com", "Ada Admin", ALL),
        "lead": await _person(session, workspace, "lead@acme.example.com", "Lee Lead", STAFF),
        "member": await _person(session, workspace, "member@acme.example.com", "Mo Member", STAFF),
        "outsider": await _person(
            session, workspace, "outsider@acme.example.com", "Otto Outside", STAFF
        ),
        "foreign": await _person(
            session, other_workspace, "spy@globex.example.com", "Sly Globex", ALL
        ),
    }


def _uid(people: dict, who: str) -> str:
    return people[who][0]


def _h(people: dict, who: str) -> dict[str, str]:
    return people[who][1]


async def _team(c: AsyncClient, people: dict, name: str = "Sales") -> dict:
    r = await c.post(
        "/api/v1/teams",
        headers=_h(people, "admin"),
        json={
            "name": name,
            "members": [
                {"user_id": _uid(people, "lead"), "role": "lead"},
                {"user_id": _uid(people, "member")},
            ],
        },
    )
    assert r.status_code == 201, r.text
    return r.json()


def _slot(hours: int = 24) -> dict[str, str]:
    start = (datetime.now(UTC) + timedelta(hours=hours)).replace(microsecond=0)
    return {"start_at": start.isoformat(), "end_at": (start + timedelta(minutes=30)).isoformat()}


# ── teams ─────────────────────────────────────────────────────────────────
async def test_team_lifecycle_and_validation(crm_client: AsyncClient, people: dict) -> None:
    team = await _team(crm_client, people)
    assert {(m["email"], m["role"]) for m in team["members"]} == {
        ("lead@acme.example.com", "lead"),
        ("member@acme.example.com", "member"),
    }
    assert team["can_manage"] is True

    dup = await crm_client.post(
        "/api/v1/teams", headers=_h(people, "admin"), json={"name": "Sales"}
    )
    assert dup.status_code == 409
    foreign = await crm_client.post(
        "/api/v1/teams",
        headers=_h(people, "admin"),
        json={"name": "Spies", "members": [{"user_id": _uid(people, "foreign")}]},
    )
    assert foreign.status_code == 422  # someone from another workspace

    listed = await crm_client.get("/api/v1/teams", headers=_h(people, "member"))
    assert [t["name"] for t in listed.json()] == ["Sales"] and listed.json()[0][
        "can_manage"
    ] is False
    people_list = await crm_client.get("/api/v1/teams/people", headers=_h(people, "member"))
    assert "spy@globex.example.com" not in {p["email"] for p in people_list.json()}

    assert (
        await crm_client.delete(f"/api/v1/teams/{team['id']}", headers=_h(people, "admin"))
    ).status_code == 204
    assert (await crm_client.get("/api/v1/teams", headers=_h(people, "admin"))).json() == []


async def test_a_lead_manages_their_team_but_cannot_delete_it(
    crm_client: AsyncClient, people: dict
) -> None:
    team = await _team(crm_client, people)
    url = f"/api/v1/teams/{team['id']}"
    roster = {
        "members": [
            {"user_id": _uid(people, "lead"), "role": "lead"},
            {"user_id": _uid(people, "outsider")},
        ]
    }
    assert (
        await crm_client.put(f"{url}/members", headers=_h(people, "member"), json=roster)
    ).status_code == 403
    r = await crm_client.put(f"{url}/members", headers=_h(people, "lead"), json=roster)
    assert r.status_code == 200 and {m["email"] for m in r.json()["members"]} == {
        "lead@acme.example.com",
        "outsider@acme.example.com",
    }
    no_lead = {"members": [{"user_id": _uid(people, "outsider")}]}
    assert (
        await crm_client.put(f"{url}/members", headers=_h(people, "lead"), json=no_lead)
    ).status_code == 422
    assert (
        await crm_client.patch(url, headers=_h(people, "lead"), json={"name": "Sales EMEA"})
    ).json()["name"] == "Sales EMEA"
    assert (await crm_client.delete(url, headers=_h(people, "lead"))).status_code == 403


# ── rooms ─────────────────────────────────────────────────────────────────
async def test_a_full_team_room_follows_the_team(crm_client: AsyncClient, people: dict) -> None:
    team = await _team(crm_client, people)
    room = await crm_client.post(
        "/api/v1/syncup/rooms",
        headers=_h(people, "member"),
        json={"name": "Sales standup", "team_id": team["id"], "access": "team"},
    )
    assert room.status_code == 201, room.text
    rid = room.json()["id"]
    assert {m["email"] for m in room.json()["members"]} == {
        "lead@acme.example.com",
        "member@acme.example.com",
    }

    async def visible(who: str) -> list[str]:
        return [
            r["name"]
            for r in (await crm_client.get("/api/v1/syncup/rooms", headers=_h(people, who))).json()
        ]

    assert await visible("lead") == ["Sales standup"]
    assert await visible("outsider") == []
    assert (
        await crm_client.get(f"/api/v1/syncup/rooms/{rid}/meetings", headers=_h(people, "outsider"))
    ).status_code == 404

    await crm_client.put(
        f"/api/v1/teams/{team['id']}/members",
        headers=_h(people, "admin"),
        json={
            "members": [
                {"user_id": _uid(people, "lead"), "role": "lead"},
                {"user_id": _uid(people, "member")},
                {"user_id": _uid(people, "outsider")},
            ]
        },
    )
    assert await visible("outsider") == ["Sales standup"]  # joined the team → joined the room


async def test_a_members_room_is_only_for_the_listed_people(
    crm_client: AsyncClient, people: dict
) -> None:
    team = await _team(crm_client, people)
    r = await crm_client.post(
        "/api/v1/syncup/rooms",
        headers=_h(people, "member"),
        json={
            "name": "Deal desk",
            "team_id": team["id"],
            "access": "members",
            "member_ids": [_uid(people, "outsider")],
        },
    )
    room = r.json()
    assert room["can_manage"] is True  # its creator
    assert {m["email"] for m in room["members"]} == {"outsider@acme.example.com"}
    url = f"/api/v1/syncup/rooms/{room['id']}"
    body = {"name": "Deal desk", "team_id": team["id"], "access": "members", "member_ids": []}
    assert (
        await crm_client.patch(url, headers=_h(people, "outsider"), json=body)
    ).status_code == 403  # member, not manager
    assert (
        await crm_client.patch(url, headers=_h(people, "lead"), json=body)
    ).status_code == 200  # lead of its team
    assert (
        await crm_client.get(f"{url}/meetings", headers=_h(people, "outsider"))
    ).status_code == 404  # removed

    spy = await crm_client.post(
        "/api/v1/syncup/rooms",
        headers=_h(people, "member"),
        json={"name": "Leak", "access": "members", "member_ids": [_uid(people, "foreign")]},
    )
    assert spy.status_code == 422
    assert (
        await crm_client.get(f"{url}/meetings", headers=_h(people, "foreign"))
    ).status_code == 404


# ── meetings ──────────────────────────────────────────────────────────────
async def test_meetings_invite_room_members_only_and_stay_in_the_room(
    crm_client: AsyncClient, people: dict
) -> None:
    team = await _team(crm_client, people)
    rid = (
        await crm_client.post(
            "/api/v1/syncup/rooms",
            headers=_h(people, "lead"),
            json={"name": "Pipeline review", "team_id": team["id"], "access": "team"},
        )
    ).json()["id"]
    url = f"/api/v1/syncup/rooms/{rid}/meetings"

    m = await crm_client.post(
        url, headers=_h(people, "member"), json={"title": "Weekly", "agenda": "Numbers", **_slot()}
    )
    assert m.status_code == 201, m.text
    meeting = m.json()
    assert meeting["invitees"] == ["lead@acme.example.com", "member@acme.example.com"]
    assert meeting["warning"]  # Google isn't connected in tests: saved, with a note

    outside = await crm_client.post(
        url,
        headers=_h(people, "member"),
        json={"title": "x", "attendee_ids": [_uid(people, "outsider")], **_slot()},
    )
    assert outside.status_code == 422
    picked = await crm_client.post(
        url,
        headers=_h(people, "lead"),
        json={"title": "1:1", "attendee_ids": [_uid(people, "member")], **_slot(48)},
    )
    assert picked.json()["invitees"] == [
        "lead@acme.example.com",
        "member@acme.example.com",
    ]  # the organiser comes too
    assert (
        await crm_client.post(url, headers=_h(people, "outsider"), json={"title": "x", **_slot()})
    ).status_code == 404

    # someone else's meeting: a plain member can't touch it, the room's manager can
    mid_url = f"{url}/{picked.json()['id']}"
    assert (await crm_client.delete(mid_url, headers=_h(people, "member"))).status_code == 403
    assert (
        await crm_client.delete(f"{url}/{meeting['id']}", headers=_h(people, "member"))
    ).status_code == 204  # organiser
    assert (await crm_client.delete(mid_url, headers=_h(people, "lead"))).status_code == 204
    assert (await crm_client.get(url, headers=_h(people, "member"))).json() == []


async def test_a_capsule_holds_one_meeting_at_a_time(crm_client: AsyncClient, people: dict) -> None:
    team = await _team(crm_client, people)
    rid = (
        await crm_client.post(
            "/api/v1/syncup/rooms",
            headers=_h(people, "lead"),
            json={"name": "Board room", "team_id": team["id"], "access": "team"},
        )
    ).json()["id"]
    url = f"/api/v1/syncup/rooms/{rid}/meetings"
    lead = _h(people, "lead")
    t0 = (datetime.now(UTC) + timedelta(days=2)).replace(minute=0, second=0, microsecond=0)

    def at(start_min: int, end_min: int) -> dict[str, str]:
        return {
            "start_at": (t0 + timedelta(minutes=start_min)).isoformat(),
            "end_at": (t0 + timedelta(minutes=end_min)).isoformat(),
        }

    first = await crm_client.post(url, headers=lead, json={"title": "Planning", **at(0, 60)})
    assert first.status_code == 201, first.text
    clash = await crm_client.post(url, headers=lead, json={"title": "Overlap", **at(30, 90)})
    assert clash.status_code == 409
    assert "Planning" in clash.json()["detail"]
    inside = await crm_client.post(url, headers=lead, json={"title": "Inside", **at(15, 45)})
    assert inside.status_code == 409
    after = await crm_client.post(url, headers=lead, json={"title": "Back to back", **at(60, 90)})
    assert after.status_code == 201, after.text  # ending at 10:00 and starting at 10:00 is fine

    # moving a meeting within its own slot is fine; onto another one is not
    mid = first.json()["id"]
    moved = await crm_client.patch(
        f"{url}/{mid}", headers=lead, json={"title": "Planning", **at(0, 45)}
    )
    assert moved.status_code == 200, moved.text
    onto = await crm_client.patch(
        f"{url}/{mid}", headers=lead, json={"title": "Planning", **at(50, 80)}
    )
    assert onto.status_code == 409

    # the week view: meetings overlapping a range, oldest first
    week = await crm_client.get(
        url,
        headers=lead,
        params={"start": t0.isoformat(), "end": (t0 + timedelta(days=7)).isoformat()},
    )
    assert [m["title"] for m in week.json()] == ["Planning", "Back to back"]
    empty = {
        "start": (t0 + timedelta(days=1)).isoformat(),
        "end": (t0 + timedelta(days=2)).isoformat(),
    }
    assert (await crm_client.get(url, headers=lead, params=empty)).json() == []
    for bad in (
        {"start": t0.isoformat()},
        {"start": t0.isoformat(), "end": (t0 - timedelta(hours=1)).isoformat()},
        {"start": t0.isoformat(), "end": (t0 + timedelta(days=90)).isoformat()},
    ):
        assert (await crm_client.get(url, headers=lead, params=bad)).status_code == 422

    # another capsule is a different room: the same time is free there
    other = (
        await crm_client.post(
            "/api/v1/syncup/rooms",
            headers=lead,
            json={"name": "Huddle", "team_id": team["id"], "access": "team"},
        )
    ).json()["id"]
    elsewhere = await crm_client.post(
        f"/api/v1/syncup/rooms/{other}/meetings",
        headers=lead,
        json={"title": "Huddle", **at(0, 60)},
    )
    assert elsewhere.status_code == 201, elsewhere.text


async def test_room_meetings_are_hidden_on_the_calendar_from_people_outside(
    crm_client: AsyncClient, people: dict
) -> None:
    team = await _team(crm_client, people)
    rid = (
        await crm_client.post(
            "/api/v1/syncup/rooms",
            headers=_h(people, "lead"),
            json={"name": "Board prep", "team_id": team["id"], "access": "team"},
        )
    ).json()["id"]
    meeting = (
        await crm_client.post(
            f"/api/v1/syncup/rooms/{rid}/meetings",
            headers=_h(people, "lead"),
            json={"title": "Board prep", **_slot()},
        )
    ).json()
    window = {
        "start": (datetime.now(UTC) - timedelta(days=1)).isoformat(),
        "end": (datetime.now(UTC) + timedelta(days=7)).isoformat(),
    }

    async def titles(who: str) -> list[str]:
        r = await crm_client.get("/api/v1/calendar/events", headers=_h(people, who), params=window)
        assert r.status_code == 200, r.text
        return [e["title"] for e in r.json()]

    assert await titles("member") == ["Board prep"]
    assert await titles("outsider") == []
    assert await titles("admin") == ["Board prep"]  # workspace admins oversee every room
    # the calendar can't rewrite a room meeting's guest list behind the room's back
    edit = await crm_client.patch(
        f"/api/v1/calendar/events/{meeting['id']}",
        headers=_h(people, "admin"),
        json={"title": "Hijack", "invitees": ["spy@globex.example.com"], **_slot()},
    )
    assert edit.status_code == 409


async def test_permissions_are_enforced(
    crm_client: AsyncClient, people: dict, unprivileged_token: str
) -> None:
    nobody = {"Authorization": f"Bearer {unprivileged_token}"}
    assert (await crm_client.get("/api/v1/teams", headers=nobody)).status_code == 403
    assert (await crm_client.get("/api/v1/syncup/rooms", headers=nobody)).status_code == 403
    assert (
        await crm_client.post("/api/v1/teams", headers=_h(people, "member"), json={"name": "Mine"})
    ).status_code == 403
    team = await _team(crm_client, people)
    assert (
        await crm_client.patch(
            f"/api/v1/teams/{team['id']}", headers=_h(people, "foreign"), json={"name": "x"}
        )
    ).status_code == 404


# ── video: Google Meet, Zoom, a pasted link, and starting a meeting ───────
async def _capsule(c: AsyncClient, people: dict) -> str:
    team = await _team(c, people)
    r = await c.post(
        "/api/v1/syncup/rooms",
        headers=_h(people, "lead"),
        json={"name": "Demo room", "team_id": team["id"], "access": "team"},
    )
    return r.json()["id"]


async def test_a_pasted_link_is_the_meeting_and_starts_for_everyone(
    crm_client: AsyncClient, people: dict
) -> None:
    url = f"/api/v1/syncup/rooms/{await _capsule(crm_client, people)}/meetings"
    link = "https://teams.microsoft.com/l/meetup-join/abc"
    m = await crm_client.post(
        url,
        headers=_h(people, "lead"),
        json={"title": "Client call", "video": "link", "video_url": link, **_slot()},
    )
    assert m.status_code == 201, m.text
    assert (m.json()["video"], m.json()["meet_url"]) == ("link", link)
    mid = m.json()["id"]
    for who in ("lead", "member"):
        s = await crm_client.post(f"{url}/{mid}/start", headers=_h(people, who))
        assert s.status_code == 200, s.text
        assert s.json() == {"url": link, "host": False, "video": "link", "warning": None}
    assert (
        await crm_client.post(f"{url}/{mid}/start", headers=_h(people, "outsider"))
    ).status_code == 404
    assert (
        await crm_client.post(f"{url}/{mid}/start", headers=_h(people, "foreign"))
    ).status_code == 404

    # in person: no link, so there is nothing to start
    off = await crm_client.patch(
        f"{url}/{mid}",
        headers=_h(people, "lead"),
        json={"title": "Client call", "video": "none", **_slot()},
    )
    assert (off.json()["video"], off.json()["meet_url"]) == (None, None)
    assert (
        await crm_client.post(f"{url}/{mid}/start", headers=_h(people, "lead"))
    ).status_code == 409


async def test_an_ended_meeting_cannot_be_started(
    crm_client: AsyncClient, people: dict, session: AsyncSession
) -> None:
    url = f"/api/v1/syncup/rooms/{await _capsule(crm_client, people)}/meetings"
    body = {"title": "Done", "video": "link", "video_url": "https://meet.example.com/x"}
    # a meeting can't be booked in the past (QA ORN-37) ...
    past = await crm_client.post(url, headers=_h(people, "lead"), json={**body, **_slot(-2)})
    assert past.status_code == 422
    assert "hasn't passed" in past.json()["detail"]
    # ... so book one ahead and let its time go by
    m = await crm_client.post(url, headers=_h(people, "lead"), json={**body, **_slot()})
    assert m.status_code == 201, m.text
    ended = datetime.now(UTC) - timedelta(hours=2)
    await session.execute(
        update(CalendarEvent)
        .where(CalendarEvent.id == uuid.UUID(m.json()["id"]))
        .values(start_at=ended, end_at=ended + timedelta(minutes=30))
    )
    await session.flush()
    s = await crm_client.post(f"{url}/{m.json()['id']}/start", headers=_h(people, "lead"))
    assert s.status_code == 409
    assert "ended" in s.json()["detail"]


async def test_zoom_without_a_connection_saves_with_a_warning(
    crm_client: AsyncClient, people: dict
) -> None:
    url = f"/api/v1/syncup/rooms/{await _capsule(crm_client, people)}/meetings"
    m = await crm_client.post(
        url, headers=_h(people, "lead"), json={"title": "Z", "video": "zoom", **_slot()}
    )
    assert m.status_code == 201, m.text
    assert m.json()["video"] == "zoom" and m.json()["meet_url"] is None
    assert "connect Zoom" in m.json()["warning"]


async def test_zoom_gives_the_host_link_only_to_the_organiser_and_managers(
    crm_client: AsyncClient, people: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    from types import SimpleNamespace

    from apps.crm_api.services import meetings
    from shared.integrations import zoom as zm

    made: list[str] = []
    deleted: list[str] = []

    async def connected(db: AsyncSession, ws: object) -> tuple[SimpleNamespace, str]:
        return SimpleNamespace(), "zoom-token"

    def create(token: str, **kw: object) -> dict[str, str]:
        made.append(str(kw["title"]))
        return {"id": f"9{len(made)}", "join_url": f"https://zoom.us/j/9{len(made)}"}

    monkeypatch.setattr(meetings, "zoom", connected)
    monkeypatch.setattr(zm, "create_meeting", create)
    monkeypatch.setattr(zm, "update_meeting", lambda token, mid, **kw: None)
    monkeypatch.setattr(zm, "delete_meeting", lambda token, mid: deleted.append(mid))
    monkeypatch.setattr(zm, "host_url", lambda token, mid: f"https://zoom.us/s/{mid}?zak=host")

    url = f"/api/v1/syncup/rooms/{await _capsule(crm_client, people)}/meetings"
    m = await crm_client.post(
        url, headers=_h(people, "member"), json={"title": "Standup", "video": "zoom", **_slot()}
    )
    assert m.status_code == 201, m.text
    body = m.json()
    assert (body["video"], body["meet_url"]) == ("zoom", "https://zoom.us/j/91")
    assert "zak" not in str(body)  # the host link is never stored or listed
    start = f"{url}/{body['id']}/start"

    host = (await crm_client.post(start, headers=_h(people, "member"))).json()  # organiser
    assert host["host"] is True and host["url"] == "https://zoom.us/s/91?zak=host"
    manager = (await crm_client.post(start, headers=_h(people, "lead"))).json()  # capsule lead
    assert manager["host"] is True
    guest = await crm_client.post(start, headers=_h(people, "admin"))  # admin manages too
    assert guest.json()["host"] is True

    # a plain member who didn't organise it only gets the join link
    other = await crm_client.post(
        url, headers=_h(people, "lead"), json={"title": "Lead's call", "video": "zoom", **_slot(48)}
    )
    as_member = (
        await crm_client.post(f"{url}/{other.json()['id']}/start", headers=_h(people, "member"))
    ).json()
    assert as_member == {
        "url": "https://zoom.us/j/92",
        "host": False,
        "video": "zoom",
        "warning": None,
    }

    # switching away from Zoom removes the Zoom meeting; cancelling removes it too
    moved = await crm_client.patch(
        f"{url}/{body['id']}",
        headers=_h(people, "member"),
        json={
            "title": "Standup",
            "video": "link",
            "video_url": "https://meet.example.com/s",
            **_slot(),
        },
    )
    assert moved.json()["video"] == "link" and deleted == ["91"]
    assert (
        await crm_client.delete(f"{url}/{other.json()['id']}", headers=_h(people, "lead"))
    ).status_code == 204
    assert deleted == ["91", "92"]
