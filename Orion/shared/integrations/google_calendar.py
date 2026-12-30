"""Google Calendar + Meet for the CRM calendar.

One Google account per workspace (whoever clicks "Connect Google Calendar").
Events scheduled in ORION are created on that account's primary calendar
with a Meet room; Google emails the invitees. Tokens live only as vault
ciphertext in `integration_connections` (provider "google_calendar").

The OAuth state and token storage are shared with Zoom (connected_account).
"""

from __future__ import annotations

import re
import secrets
import time
import uuid
from datetime import datetime
from typing import Any
from urllib.parse import urlencode, urlsplit

import httpx

from shared.config.settings import get_settings
from shared.integrations import connected_account as ca
from shared.integrations.connected_account import STATE_TTL, Credentials, seal, unseal
from shared.timezones import DEFAULT_TIMEZONE, zone

PROVIDER = "google_calendar"
#: Lets ORION change a Meet room's "who may join without asking" setting.
MEET_SCOPE = "https://www.googleapis.com/auth/meetings.space.settings"
SCOPES = f"openid email https://www.googleapis.com/auth/calendar.events {MEET_SCOPE}"
MEET_API = "https://meet.googleapis.com/v2"
_MEET_CODE = re.compile(r"^[a-z]{3}-[a-z]{4}-[a-z]{3}$")
AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"
EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events"


class GoogleError(Exception):
    """Google refused, or the integration isn't configured."""


class NotConfiguredError(GoogleError):
    pass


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


# ── signed state (shared with Zoom) ───────────────────────────────────────
def make_state(workspace_id: uuid.UUID, user_id: uuid.UUID, redirect_uri: str) -> str:
    return ca.make_state("google", workspace_id, user_id, redirect_uri)


def read_state(state: str, workspace_id: uuid.UUID, user_id: uuid.UUID, redirect_uri: str) -> str:
    """Validate the state and return its nonce (the caller marks it used)."""
    try:
        return ca.read_state("google", state, workspace_id, user_id, redirect_uri)
    except ca.StateError as exc:
        raise GoogleError(str(exc)) from exc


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
          invitees: list[str], with_meet: bool, timezone: str = DEFAULT_TIMEZONE,
          all_day: bool = False) -> dict[str, Any]:
    # Google needs the zone to place the event (and its recurrences) right; the
    # times are sent in that same zone so the two always agree.
    tz = zone(timezone)
    body: dict[str, Any] = {
        "summary": title,
        "description": notes or "",
        "start": {"dateTime": start.astimezone(tz).isoformat(), "timeZone": tz.key},
        "end": {"dateTime": end.astimezone(tz).isoformat(), "timeZone": tz.key},
        "attendees": [{"email": e} for e in invitees],
    }
    if all_day:
        # Whole days, as dates in that zone; Google's end date is exclusive.
        body["start"] = {"date": start.astimezone(tz).date().isoformat()}
        body["end"] = {"date": end.astimezone(tz).date().isoformat()}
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


def create_event(access_token: str, *, notify: bool = True, **kw: Any) -> dict[str, Any]:
    r = httpx.post(EVENTS_URL, params={"conferenceDataVersion": 1, "sendUpdates": "all" if notify else "none"},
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


def meeting_code(meet_url: str | None) -> str | None:
    """The room's code from a Meet link (abc-defg-hij), or None if it isn't one."""
    try:
        parts = urlsplit(meet_url or "")
    except ValueError:
        return None
    code = parts.path.strip("/").split("/")[0].lower()
    return code if parts.hostname == "meet.google.com" and _MEET_CODE.match(code) else None


def open_room(access_token: str, meet_url: str) -> bool:
    """Let people with the link straight in, with no "ask to join" screen.

    Meet's own default keeps anyone the host's organisation doesn't know
    waiting until the host admits them, which also catches invited people
    signed in to a different Google account. Returns False when the link is
    not a Meet room. Needs MEET_SCOPE and the Meet API enabled for the project.
    """
    code = meeting_code(meet_url)
    if code is None:
        return False
    headers = {"Authorization": f"Bearer {access_token}"}
    space = _check(httpx.get(f"{MEET_API}/spaces/{code}", headers=headers, timeout=8.0), "read the Meet room")
    if (space.get("config") or {}).get("accessType") == "OPEN":
        return True
    _check(httpx.patch(f"{MEET_API}/{space['name']}", params={"updateMask": "config.accessType"}, headers=headers,
                       json={"config": {"accessType": "OPEN"}}, timeout=8.0), "open the Meet room")
    return True


def delete_event(access_token: str, event_id: str) -> None:
    r = httpx.delete(f"{EVENTS_URL}/{event_id}", params={"sendUpdates": "all"},
                     headers={"Authorization": f"Bearer {access_token}"}, timeout=15.0)
    if r.status_code in (404, 410):
        return  # already gone on Google's side
    _check(r, "cancel the event")


__all__ = ["STATE_TTL", "Credentials", "GoogleError", "NotConfiguredError", "seal", "unseal"]
