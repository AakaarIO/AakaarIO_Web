"""How a Sync-up meeting is held (Meet, Zoom, a pasted link), without a network."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from pydantic import ValidationError

from apps.crm_api.routers.syncup import MeetingIn
from shared.integrations import google_calendar as gc
from shared.integrations import zoom as zm

START = datetime(2026, 12, 1, 10, 0, tzinfo=UTC)


def _meeting(**kw: object) -> MeetingIn:
    return MeetingIn(title="Sync", start_at=START, end_at=START + timedelta(minutes=45), **kw)


class TestVideoChoice:
    def test_google_meet_is_the_default(self) -> None:
        assert _meeting().video == "google_meet"

    def test_a_pasted_link_is_kept(self) -> None:
        m = _meeting(video="link", video_url="  https://teams.microsoft.com/l/meetup-join/abc  ")
        assert m.video_url == "https://teams.microsoft.com/l/meetup-join/abc"

    @pytest.mark.parametrize(
        "url",
        [
            None,
            "",
            "http://zoom.us/j/123",  # not encrypted
            "javascript:alert(1)",
            "https://",
            "https://user:secret@meet.example.com/room",  # credentials in the link
            "meet.google.com/abc-defg-hij",
        ],
    )
    def test_a_pasted_link_must_be_a_plain_https_url(self, url: str | None) -> None:
        with pytest.raises(ValidationError):
            _meeting(video="link", video_url=url)

    def test_a_link_is_dropped_unless_link_is_chosen(self) -> None:
        assert _meeting(video="zoom", video_url="https://zoom.us/j/1").video_url is None

    def test_unknown_video_is_refused(self) -> None:
        with pytest.raises(ValidationError):
            _meeting(video="skype")


class TestZoom:
    def test_meeting_body(self) -> None:
        body = zm._body(
            title="Pipeline review",
            start=datetime(2026, 12, 1, 15, 30, tzinfo=UTC),
            end=datetime(2026, 12, 1, 16, 15, tzinfo=UTC),
            agenda="Numbers",
        )
        assert body["start_time"] == "2026-12-01T15:30:00Z"
        assert body["duration"] == 45
        assert body["type"] == 2
        # Invited people walk straight in, before the host too.
        assert body["settings"]["waiting_room"] is False
        assert body["settings"]["join_before_host"] is True

    def test_states_are_not_interchangeable_with_google(self) -> None:
        ws, user, redirect = uuid.uuid4(), uuid.uuid4(), "https://orion.example.com/calendar/zoom"
        zoom_state = zm.make_state(ws, user, redirect)
        assert zm.read_state(zoom_state, ws, user, redirect)
        with pytest.raises(gc.GoogleError):
            gc.read_state(zoom_state, ws, user, redirect)
        with pytest.raises(zm.ZoomError):
            zm.read_state(gc.make_state(ws, user, redirect), ws, user, redirect)

    def test_not_configured_without_credentials(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(
            zm, "_client", lambda: (_ for _ in ()).throw(zm.NotConfiguredError("x"))
        )
        assert zm.configured() is False
        with pytest.raises(zm.NotConfiguredError):
            zm.authorization_url("state", "https://orion.example.com/calendar/zoom")
