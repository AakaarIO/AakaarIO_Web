"""Invited people walk straight into a meeting: the Meet room is opened and
Zoom's waiting room is off."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.services import meetings
from apps.crm_api.services import notify as nt
from shared.db.models.integration_connection import IntegrationConnection
from shared.integrations import google_calendar as gc
from shared.integrations import zoom as zm
from tests.integration.test_access_levels import Company, co  # noqa: F401

pytestmark = pytest.mark.integration

MEET = "https://meet.google.com/abc-defg-hij"


@pytest.fixture(autouse=True)
def _no_background_send(monkeypatch: pytest.MonkeyPatch) -> None:
    async def later() -> None:
        return None

    monkeypatch.setattr(nt, "deliver_soon", later)


async def _connected(session: AsyncSession, c: Company, monkeypatch: pytest.MonkeyPatch, scopes: list[str]) -> list[Any]:
    """Google connected with these permissions; returns the list open_room's calls land in."""
    conn = IntegrationConnection(workspace_id=c.workspace_id, provider=gc.PROVIDER, status="connected", scopes=scopes,
                                 encrypted_credential=b"sealed")
    session.add(conn)
    await session.commit()

    async def google(db: AsyncSession, ws: uuid.UUID) -> tuple[IntegrationConnection, str]:
        found = await meetings.connection(db, ws)
        assert found is not None
        return found, "token"

    opened: list[Any] = []
    monkeypatch.setattr(meetings, "google", google)
    monkeypatch.setattr(gc, "create_event", lambda token, **kw: {"id": "g1", "html_link": None, "meet_url": MEET})
    monkeypatch.setattr(gc, "update_event", lambda token, event_id, **kw: {"id": event_id, "html_link": None, "meet_url": MEET})
    monkeypatch.setattr(gc, "open_room", lambda token, url: opened.append((token, url)) or True)
    return opened


def _body(title: str = "Design review") -> dict[str, Any]:
    start = datetime.now(UTC).replace(microsecond=0) + timedelta(days=2)
    return {"title": title, "start_at": start.isoformat(), "end_at": (start + timedelta(hours=1)).isoformat(),
            "invitees": ["guest@example.com"], "google_meet": True}


async def test_a_new_meet_room_is_opened_and_again_when_the_meeting_is_changed(
    crm_client: AsyncClient, session: AsyncSession, co: Company, monkeypatch: pytest.MonkeyPatch  # noqa: F811
) -> None:
    opened = await _connected(session, co, monkeypatch, ["https://www.googleapis.com/auth/calendar.events", gc.MEET_SCOPE])
    r = await crm_client.post("/api/v1/calendar/events", headers=co.h("owner"), json=_body())
    assert r.status_code == 201, r.text
    assert r.json()["meet_url"] == MEET
    assert opened == [("token", MEET)]
    r = await crm_client.patch(f"/api/v1/calendar/events/{r.json()['id']}", headers=co.h("owner"), json=_body("Design review, moved"))
    assert r.status_code == 200, r.text
    assert opened == [("token", MEET), ("token", MEET)]
    status = (await crm_client.get("/api/v1/calendar/google", headers=co.h("owner"))).json()
    assert status["instant_join"] is True


async def test_a_connection_without_the_permission_is_not_asked_and_says_so(
    crm_client: AsyncClient, session: AsyncSession, co: Company, monkeypatch: pytest.MonkeyPatch  # noqa: F811
) -> None:
    opened = await _connected(session, co, monkeypatch, ["https://www.googleapis.com/auth/calendar.events"])
    r = await crm_client.post("/api/v1/calendar/events", headers=co.h("owner"), json=_body())
    assert r.status_code == 201, r.text
    assert opened == []
    status = (await crm_client.get("/api/v1/calendar/google", headers=co.h("owner"))).json()
    assert status["instant_join"] is False


async def test_google_refusing_to_open_the_room_does_not_lose_the_meeting(
    crm_client: AsyncClient, session: AsyncSession, co: Company, monkeypatch: pytest.MonkeyPatch  # noqa: F811
) -> None:
    await _connected(session, co, monkeypatch, [gc.MEET_SCOPE])

    def refuse(token: str, url: str) -> bool:
        raise gc.GoogleError("Google refused to open the Meet room (403)")

    monkeypatch.setattr(gc, "open_room", refuse)
    r = await crm_client.post("/api/v1/calendar/events", headers=co.h("owner"), json=_body())
    assert r.status_code == 201, r.text
    assert r.json()["meet_url"] == MEET
    assert r.json()["warning"] is None


def test_a_zoom_meeting_has_no_waiting_room() -> None:
    start = datetime.now(UTC)
    settings = zm._body(title="Standup", start=start, end=start + timedelta(minutes=30), agenda=None)["settings"]
    assert settings["waiting_room"] is False
    assert settings["join_before_host"] is True
