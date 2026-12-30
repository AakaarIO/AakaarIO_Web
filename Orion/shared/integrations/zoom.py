"""Zoom meetings for Sync-up.

One Zoom account per workspace (whoever clicks "Connect Zoom"). A Sync-up
meeting can get a Zoom meeting on that account: everyone receives the join
link, and the host link (`start_url`) is fetched fresh when the organiser
starts the meeting — it signs in as the account's host and expires, so ORION
never stores it. Tokens live only as vault ciphertext in
`integration_connections` (provider "zoom").
"""

from __future__ import annotations

import contextlib
import time
import uuid
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlencode

import httpx

from shared.config.settings import get_settings
from shared.integrations import connected_account as ca
from shared.integrations.connected_account import STATE_TTL, Credentials, seal, unseal

PROVIDER = "zoom"
AUTHORIZE_URL = "https://zoom.us/oauth/authorize"
TOKEN_URL = "https://zoom.us/oauth/token"
REVOKE_URL = "https://zoom.us/oauth/revoke"
API = "https://api.zoom.us/v2"


class ZoomError(Exception):
    """Zoom refused, or the integration isn't configured."""


class NotConfiguredError(ZoomError):
    pass


def _client() -> tuple[str, str]:
    s = get_settings()
    secret = s.zoom_client_secret.get_secret_value()
    if not s.zoom_client_id or not secret:
        raise NotConfiguredError(
            "Zoom isn't configured on this server (ORION_ZOOM_CLIENT_ID unset)"
        )
    return s.zoom_client_id, secret


def configured() -> bool:
    try:
        _client()
    except NotConfiguredError:
        return False
    return True


# ── OAuth ─────────────────────────────────────────────────────────────────
def make_state(workspace_id: uuid.UUID, user_id: uuid.UUID, redirect_uri: str) -> str:
    return ca.make_state("zoom", workspace_id, user_id, redirect_uri)


def read_state(state: str, workspace_id: uuid.UUID, user_id: uuid.UUID, redirect_uri: str) -> str:
    try:
        return ca.read_state("zoom", state, workspace_id, user_id, redirect_uri)
    except ca.StateError as exc:
        raise ZoomError(str(exc)) from exc


def authorization_url(state: str, redirect_uri: str) -> str:
    client_id, _ = _client()
    query = {
        "response_type": "code",
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "state": state,
    }
    return AUTHORIZE_URL + "?" + urlencode(query)


def _token_request(data: dict[str, str]) -> Credentials:
    client_id, secret = _client()
    r = httpx.post(TOKEN_URL, data=data, auth=(client_id, secret), timeout=15.0)
    if r.status_code != 200:
        reason = r.json().get("reason", "") if r.content else ""
        raise ZoomError(
            f"Zoom refused the sign-in ({r.status_code}{': ' + reason if reason else ''})"
        )
    tok = r.json()
    expires_at = int(time.time()) + int(tok.get("expires_in", 3600))
    return Credentials(tok["access_token"], tok.get("refresh_token"), expires_at)


def exchange_code(code: str, redirect_uri: str) -> tuple[Credentials, str]:
    """Code -> credentials and the Zoom account's email."""
    creds = _token_request(
        {"grant_type": "authorization_code", "code": code, "redirect_uri": redirect_uri}
    )
    me = httpx.get(f"{API}/users/me", headers=_auth(creds.access_token), timeout=10.0)
    return creds, me.json().get("email", "") if me.status_code == 200 else ""


def fresh(creds: Credentials) -> tuple[Credentials, bool]:
    """Usable credentials and whether they changed. Zoom rotates refresh tokens."""
    if creds.expires_at - 60 > time.time():
        return creds, False
    if not creds.refresh_token:
        raise ZoomError("Zoom access expired — reconnect Zoom")
    renewed = _token_request({"grant_type": "refresh_token", "refresh_token": creds.refresh_token})
    return Credentials(
        renewed.access_token, renewed.refresh_token or creds.refresh_token, renewed.expires_at
    ), True


def revoke(creds: Credentials) -> None:
    try:
        client_id, secret = _client()
        httpx.post(
            REVOKE_URL, data={"token": creds.access_token}, auth=(client_id, secret), timeout=10.0
        )
    except (httpx.HTTPError, NotConfiguredError):
        pass  # disconnecting locally still succeeds


# ── meetings ──────────────────────────────────────────────────────────────
def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _check(r: httpx.Response, action: str) -> dict[str, Any]:
    if r.status_code in (401, 403):
        raise ZoomError(f"Zoom refused to {action} ({r.status_code}) — reconnect Zoom")
    if r.status_code >= 400:
        msg = ""
        with contextlib.suppress(ValueError):
            msg = r.json().get("message", "")
        raise ZoomError(f"Zoom couldn't {action}: {msg or r.status_code}")
    return r.json() if r.content else {}


def _body(*, title: str, start: datetime, end: datetime, agenda: str | None) -> dict[str, Any]:
    return {
        "topic": title[:200],
        "type": 2,  # scheduled
        "start_time": start.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "duration": max(1, round((end - start).total_seconds() / 60)),
        "timezone": "UTC",
        "agenda": (agenda or "")[:2000],
        # No waiting room: the people invited get the link from ORION and walk straight in,
        # before the host too.
        "settings": {"waiting_room": False, "join_before_host": True, "jbh_time": 0, "mute_upon_entry": True},
    }


def create_meeting(token: str, **kw: Any) -> dict[str, str]:
    r = httpx.post(f"{API}/users/me/meetings", headers=_auth(token), json=_body(**kw), timeout=20.0)
    m = _check(r, "create the meeting")
    return {"id": str(m["id"]), "join_url": m["join_url"]}


def update_meeting(token: str, meeting_id: str, **kw: Any) -> None:
    r = httpx.patch(
        f"{API}/meetings/{meeting_id}", headers=_auth(token), json=_body(**kw), timeout=20.0
    )
    _check(r, "update the meeting")


def delete_meeting(token: str, meeting_id: str) -> None:
    r = httpx.delete(f"{API}/meetings/{meeting_id}", headers=_auth(token), timeout=15.0)
    if r.status_code == 404:
        return  # already gone on Zoom's side
    _check(r, "cancel the meeting")


def host_url(token: str, meeting_id: str) -> str:
    """A fresh host link (it expires, so it's read at start time, never stored)."""
    m = _check(
        httpx.get(f"{API}/meetings/{meeting_id}", headers=_auth(token), timeout=10.0),
        "open the meeting",
    )
    return m["start_url"]


__all__ = [
    "PROVIDER",
    "STATE_TTL",
    "NotConfiguredError",
    "ZoomError",
    "authorization_url",
    "configured",
    "create_meeting",
    "delete_meeting",
    "exchange_code",
    "fresh",
    "host_url",
    "make_state",
    "read_state",
    "revoke",
    "seal",
    "unseal",
    "update_meeting",
]
