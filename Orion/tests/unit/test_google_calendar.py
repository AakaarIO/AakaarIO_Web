"""Google Calendar integration: signed OAuth state and the event payload."""

from __future__ import annotations

import time
import uuid
from datetime import UTC, datetime, timedelta

import pytest

from shared.integrations import google_calendar as gc

WS, USER, OTHER = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
REDIRECT = "https://aakaario.com/crm/calendar/google"


def test_state_round_trip() -> None:
    state = gc.make_state(WS, USER, REDIRECT)
    assert gc.read_state(state, WS, USER, REDIRECT)


@pytest.mark.parametrize(
    ("ws", "user", "redirect"),
    [(OTHER, USER, REDIRECT), (WS, OTHER, REDIRECT), (WS, USER, "https://evil.example/cb")],
)
def test_state_is_bound_to_workspace_user_and_redirect(ws, user, redirect) -> None:
    state = gc.make_state(WS, USER, REDIRECT)
    with pytest.raises(gc.GoogleError):
        gc.read_state(state, ws, user, redirect)


def test_tampered_state_is_rejected() -> None:
    body, sig = gc.make_state(WS, USER, REDIRECT).rsplit(".", 1)
    with pytest.raises(gc.GoogleError):
        gc.read_state(body + "." + ("0" if sig[0] != "0" else "1") + sig[1:], WS, USER, REDIRECT)
    with pytest.raises(gc.GoogleError):
        gc.read_state("garbage", WS, USER, REDIRECT)


def test_expired_state_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    state = gc.make_state(WS, USER, REDIRECT)
    real = time.time
    monkeypatch.setattr(gc.time, "time", lambda: real() + gc.STATE_TTL + 5)
    with pytest.raises(gc.GoogleError):
        gc.read_state(state, WS, USER, REDIRECT)


def test_event_body_asks_for_a_meet_room_and_invites() -> None:
    start = datetime(2026, 11, 17, 4, 0, tzinfo=UTC)
    body = gc._body(title="Standup", start=start, end=start + timedelta(minutes=30), notes="daily",
                    location="Google Meet", invitees=["a@x.com", "b@y.com"], with_meet=True)
    assert body["conferenceData"]["createRequest"]["conferenceSolutionKey"] == {"type": "hangoutsMeet"}
    assert [a["email"] for a in body["attendees"]] == ["a@x.com", "b@y.com"]
    assert "location" not in body  # "Google Meet" is the Meet link itself
    no_meet = gc._body(title="Call", start=start, end=start + timedelta(hours=1), notes=None,
                       location="Office", invitees=[], with_meet=False)
    assert "conferenceData" not in no_meet and no_meet["location"] == "Office"


def test_meet_link_is_read_from_entry_points() -> None:
    ev = {"conferenceData": {"entryPoints": [{"entryPointType": "phone", "uri": "tel:1"},
                                             {"entryPointType": "video", "uri": "https://meet.google.com/abc"}]}}
    assert gc._meet(ev) == "https://meet.google.com/abc"
    assert gc._meet({"hangoutLink": "https://meet.google.com/xyz"}) == "https://meet.google.com/xyz"
    assert gc._meet({}) is None


def test_event_body_names_its_time_zone() -> None:
    start = datetime(2026, 7, 1, 14, 0, tzinfo=UTC)
    body = gc._body(title="Sync", start=start, end=start + timedelta(hours=1), notes=None,
                    location=None, invitees=[], with_meet=False, timezone="America/New_York")
    ny = {"dateTime": "2026-07-01T10:00:00-04:00", "timeZone": "America/New_York"}
    assert body["start"] == ny
    assert body["end"]["timeZone"] == "America/New_York"
    default = gc._body(title="Sync", start=start, end=start, notes=None, location=None,
                       invitees=[], with_meet=False)
    assert default["start"] == {"dateTime": "2026-07-01T19:30:00+05:30", "timeZone": "Asia/Kolkata"}


@pytest.mark.parametrize(("url", "code"), [
    ("https://meet.google.com/abc-defg-hij", "abc-defg-hij"),
    ("https://meet.google.com/ABC-defg-hij?authuser=1", "abc-defg-hij"),
    ("https://meet.google.com/lookup/abc", None),
    ("https://zoom.us/j/123", None),
    ("https://evil.example/abc-defg-hij", None),
    (None, None),
])
def test_meeting_code_is_read_only_from_a_meet_link(url, code) -> None:
    assert gc.meeting_code(url) == code


class _Reply:
    def __init__(self, status: int, body: dict) -> None:
        self.status_code, self._body, self.content = status, body, b"x"

    def json(self) -> dict:
        return self._body


def test_a_meet_room_is_opened_so_guests_do_not_wait(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[tuple] = []

    def get(url, **kw):
        calls.append(("GET", url))
        return _Reply(200, {"name": "spaces/XYZ", "config": {"accessType": "TRUSTED"}})

    def patch(url, **kw):
        calls.append(("PATCH", url, kw["params"], kw["json"]))
        return _Reply(200, {"name": "spaces/XYZ", "config": {"accessType": "OPEN"}})

    monkeypatch.setattr(gc.httpx, "get", get)
    monkeypatch.setattr(gc.httpx, "patch", patch)
    assert gc.open_room("token", "https://meet.google.com/abc-defg-hij") is True
    assert calls == [
        ("GET", "https://meet.googleapis.com/v2/spaces/abc-defg-hij"),
        ("PATCH", "https://meet.googleapis.com/v2/spaces/XYZ", {"updateMask": "config.accessType"},
         {"config": {"accessType": "OPEN"}}),
    ]


def test_an_open_room_is_left_alone_and_other_links_are_not_touched(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(gc.httpx, "get", lambda url, **kw: _Reply(200, {"name": "spaces/XYZ", "config": {"accessType": "OPEN"}}))
    monkeypatch.setattr(gc.httpx, "patch", lambda *a, **kw: pytest.fail("an open room must not be changed"))
    assert gc.open_room("token", "https://meet.google.com/abc-defg-hij") is True
    monkeypatch.setattr(gc.httpx, "get", lambda *a, **kw: pytest.fail("not a Meet link: nothing to ask Google"))
    assert gc.open_room("token", "https://zoom.us/j/123") is False


def test_google_refusing_to_open_a_room_is_an_error_the_caller_can_catch(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(gc.httpx, "get", lambda url, **kw: _Reply(403, {"error": {"message": "no"}}))
    with pytest.raises(gc.GoogleError):
        gc.open_room("token", "https://meet.google.com/abc-defg-hij")


def test_sign_in_asks_for_the_meet_permission() -> None:
    assert gc.MEET_SCOPE in gc.SCOPES.split()
    assert "https://www.googleapis.com/auth/calendar.events" in gc.SCOPES.split()
