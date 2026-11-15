"""Google Calendar + Meet for the CRM calendar.

One Google account per workspace (whoever clicks "Connect Google Calendar").
Events scheduled in ORION are created on that account's primary calendar
with a Meet room; Google emails the invitees. Tokens live only as vault
ciphertext in `integration_connections` (provider "google_calendar").

The OAuth `state` is HMAC-signed, expiring, single-use and bound to the
workspace, the user and the redirect URI — the same scheme as the HubSpot
connection (SEC-004).
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Any
from urllib.parse import urlencode

import httpx

from shared.config.settings import get_settings
from shared.security.vault import CredentialVault, EncryptedSecret

PROVIDER = "google_calendar"
SCOPES = "openid email https://www.googleapis.com/auth/calendar.events"
AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"
EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events"
STATE_TTL = 600


class GoogleError(Exception):
    """Google refused, or the integration isn't configured."""


class NotConfiguredError(GoogleError):
    pass


@dataclass(frozen=True, slots=True)
class Credentials:
    access_token: str
    refresh_token: str | None
    expires_at: int


def _client() -> tuple[str, str]:
    s = get_settings()
    secret = s.google_client_secret.get_secret_value()
    if not s.google_client_id or not secret:
        raise NotConfiguredError("Google isn't configured on this server (ORION_GOOGLE_CLIENT_ID unset)")
    return s.google_client_id, secret


def configured() -> bool:
    try:
        _client()
    except NotConfiguredError:
        return False
    return True


# ── signed state ──────────────────────────────────────────────────────────
def _sign(body: bytes) -> str:
    key = f"google-oauth-state:{get_settings().jwt_secret.get_secret_value()}".encode()
    return hmac.new(key, body, hashlib.sha256).hexdigest()


def make_state(workspace_id: uuid.UUID, user_id: uuid.UUID, redirect_uri: str) -> str:
    body = json.dumps({"ws": str(workspace_id), "u": str(user_id), "n": secrets.token_urlsafe(16),
                       "exp": int(time.time()) + STATE_TTL, "r": redirect_uri}, separators=(",", ":")).encode()
    return base64.urlsafe_b64encode(body).decode().rstrip("=") + "." + _sign(body)


def read_state(state: str, workspace_id: uuid.UUID, user_id: uuid.UUID, redirect_uri: str) -> str:
    """Validate the state and return its nonce (the caller marks it used)."""
    try:
        b64, sig = state.rsplit(".", 1)
        body = base64.urlsafe_b64decode(b64 + "=" * (-len(b64) % 4))
        claims = json.loads(body)
    except (ValueError, json.JSONDecodeError) as exc:
        raise GoogleError("Invalid sign-in state") from exc
    if not hmac.compare_digest(sig, _sign(body)):
        raise GoogleError("Invalid sign-in state")
    if claims.get("exp", 0) < time.time():
        raise GoogleError("This connection attempt expired — start again")
    if claims.get("ws") != str(workspace_id) or claims.get("u") != str(user_id) or claims.get("r") != redirect_uri:
        raise GoogleError("This connection was started by someone else or for another workspace")
    return str(claims["n"])


# ── OAuth ─────────────────────────────────────────────────────────────────
def authorization_url(state: str, redirect_uri: str) -> str:
    client_id, _ = _client()
    return AUTHORIZE_URL + "?" + urlencode({
        "client_id": client_id, "redirect_uri": redirect_uri, "response_type": "code", "scope": SCOPES,
        "state": state, "access_type": "offline", "prompt": "consent", "include_granted_scopes": "true",
    })


def _token_request(data: dict[str, str]) -> dict[str, Any]:
    client_id, secret = _client()
    r = httpx.post(TOKEN_URL, data={**data, "client_id": client_id, "client_secret": secret}, timeout=15.0)
    if r.status_code != 200:
        raise GoogleError(f"Google refused the sign-in ({r.status_code}: {r.json().get('error', '') if r.content else ''})")
    return r.json()


def exchange_code(code: str, redirect_uri: str) -> tuple[Credentials, str, list[str]]:
    """Code -> credentials, the Google account's email, and granted scopes."""
    tok = _token_request({"grant_type": "authorization_code", "code": code, "redirect_uri": redirect_uri})
    scopes = str(tok.get("scope", "")).split()
    if "https://www.googleapis.com/auth/calendar.events" not in scopes:
        raise GoogleError("Calendar access wasn't granted — tick the calendar box on Google's screen and try again")
    creds = Credentials(tok["access_token"], tok.get("refresh_token"), int(time.time()) + int(tok.get("expires_in", 3600)))
    info = httpx.get(USERINFO_URL, headers={"Authorization": f"Bearer {creds.access_token}"}, timeout=10.0)
    email = info.json().get("email", "") if info.status_code == 200 else ""
    return creds, email, scopes


def seal(creds: Credentials) -> bytes:
    payload = json.dumps({"access_token": creds.access_token, "refresh_token": creds.refresh_token, "expires_at": creds.expires_at})
    return CredentialVault().encrypt(payload).to_bytes()


def unseal(blob: bytes) -> Credentials:
    d = json.loads(CredentialVault().decrypt(EncryptedSecret.from_bytes(blob)))
    return Credentials(d["access_token"], d.get("refresh_token"), int(d.get("expires_at", 0)))


def fresh(creds: Credentials) -> tuple[Credentials, bool]:
    """Return usable credentials and whether they changed (so the caller re-seals)."""
    if creds.expires_at - 60 > time.time():
        return creds, False
    if not creds.refresh_token:
        raise GoogleError("Google access expired — reconnect Google Calendar")
    tok = _token_request({"grant_type": "refresh_token", "refresh_token": creds.refresh_token})
    return Credentials(tok["access_token"], tok.get("refresh_token") or creds.refresh_token,
                       int(time.time()) + int(tok.get("expires_in", 3600))), True


def revoke(creds: Credentials) -> None:
    token = creds.refresh_token or creds.access_token
    try:
        httpx.post("https://oauth2.googleapis.com/revoke", data={"token": token}, timeout=10.0)
    except httpx.HTTPError:
        pass  # disconnecting locally still succeeds


# ── events ────────────────────────────────────────────────────────────────
def _body(*, title: str, start: datetime, end: datetime, notes: str | None, location: str | None,
          invitees: list[str], with_meet: bool) -> dict[str, Any]:
    body: dict[str, Any] = {
        "summary": title,
        "description": notes or "",
        "start": {"dateTime": start.isoformat()},
        "end": {"dateTime": end.isoformat()},
        "attendees": [{"email": e} for e in invitees],
    }
    if location and location.strip().lower() not in ("google meet", "meet"):
        body["location"] = location
    if with_meet:
        body["conferenceData"] = {"createRequest": {"requestId": secrets.token_hex(12),
                                                    "conferenceSolutionKey": {"type": "hangoutsMeet"}}}
    return body


def _meet(ev: dict[str, Any]) -> str | None:
    if ev.get("hangoutLink"):
        return ev["hangoutLink"]
    for ep in (ev.get("conferenceData") or {}).get("entryPoints", []):
        if ep.get("entryPointType") == "video":
            return ep.get("uri")
    return None


def _check(r: httpx.Response, action: str) -> dict[str, Any]:
    if r.status_code in (401, 403):
        raise GoogleError(f"Google refused to {action} ({r.status_code}) — reconnect Google Calendar")
    if r.status_code >= 400:
        msg = ""
        try:
            msg = r.json().get("error", {}).get("message", "")
        except ValueError:
            pass
        raise GoogleError(f"Google couldn't {action}: {msg or r.status_code}")
    return r.json() if r.content else {}


def create_event(access_token: str, **kw: Any) -> dict[str, Any]:
    r = httpx.post(EVENTS_URL, params={"conferenceDataVersion": 1, "sendUpdates": "all"},
                   headers={"Authorization": f"Bearer {access_token}"}, json=_body(**kw), timeout=20.0)
    ev = _check(r, "create the event")
    if not _meet(ev) and kw.get("with_meet"):
        # Meet rooms are usually ready at once; give a pending one a moment.
        for _ in range(3):
            time.sleep(1)
            ev = _check(httpx.get(f"{EVENTS_URL}/{ev['id']}", headers={"Authorization": f"Bearer {access_token}"},
                                  timeout=10.0), "read the event")
            if _meet(ev):
                break
    return {"id": ev["id"], "html_link": ev.get("htmlLink"), "meet_url": _meet(ev)}


def update_event(access_token: str, event_id: str, **kw: Any) -> dict[str, Any]:
    body = _body(**kw)
    if not kw.get("with_meet"):
        body.pop("conferenceData", None)
    r = httpx.patch(f"{EVENTS_URL}/{event_id}", params={"conferenceDataVersion": 1, "sendUpdates": "all"},
                    headers={"Authorization": f"Bearer {access_token}"}, json=body, timeout=20.0)
    ev = _check(r, "update the event")
    return {"id": ev["id"], "html_link": ev.get("htmlLink"), "meet_url": _meet(ev)}


def delete_event(access_token: str, event_id: str) -> None:
    r = httpx.delete(f"{EVENTS_URL}/{event_id}", params={"sendUpdates": "all"},
                     headers={"Authorization": f"Bearer {access_token}"}, timeout=15.0)
    if r.status_code in (404, 410):
        return  # already gone on Google's side
    _check(r, "cancel the event")
