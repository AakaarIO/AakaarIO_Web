# app/core/google_oauth.py
#
# "Continue with Google" — the OAuth 2.0 authorization-code flow, server side.
#
#   1. /auth/google            → redirect to Google with a random `state`
#                                (kept in the signed session cookie) so a
#                                forged callback can't log someone in.
#   2. Google → /auth/google/callback?code&state
#   3. exchange `code` for tokens server-to-server (client secret never leaves
#      this server), read the user's profile from Google, require a VERIFIED
#      email, then find-or-create the user and issue the app's normal JWT.
#   4. redirect to FRONTEND_URL/auth/callback#token=… — a URL fragment, so the
#      token isn't sent to any server or written to access logs.

from __future__ import annotations

import logging
import secrets
from urllib.parse import urlencode

import httpx

from app.core.config import FRONTEND_URL, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI

log = logging.getLogger("aakaario.oauth")

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"
STATE_KEY = "google_oauth_state"


class OAuthError(Exception):
    """Carries a short error code for the frontend (?error=<code>)."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def is_configured() -> bool:
    return bool(GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET)


def frontend(path: str) -> str:
    return f"{FRONTEND_URL}{path}"


def authorization_url(session: dict) -> str:
    state = secrets.token_urlsafe(32)
    session[STATE_KEY] = state
    params = {
        "client_id": GOOGLE_CLIENT_ID,
        "redirect_uri": GOOGLE_REDIRECT_URI,
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "prompt": "select_account",
        "access_type": "online",
    }
    return f"{AUTH_URL}?{urlencode(params)}"


def check_state(session: dict, state: str | None) -> None:
    expected = session.pop(STATE_KEY, None)
    if not expected or not state or not secrets.compare_digest(expected, state):
        raise OAuthError("google_state")


async def fetch_profile(code: str) -> dict:
    """Exchange the code and return {email, name, sub} for a verified email."""
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            tok = await client.post(
                TOKEN_URL,
                data={
                    "code": code,
                    "client_id": GOOGLE_CLIENT_ID,
                    "client_secret": GOOGLE_CLIENT_SECRET,
                    "redirect_uri": GOOGLE_REDIRECT_URI,
                    "grant_type": "authorization_code",
                },
            )
            if tok.status_code != 200:
                log.warning("Google token exchange failed: HTTP %s %s", tok.status_code, tok.text[:200])
                raise OAuthError("google_exchange")
            access_token = tok.json().get("access_token")
            if not access_token:
                raise OAuthError("google_exchange")

            info = await client.get(USERINFO_URL, headers={"Authorization": f"Bearer {access_token}"})
            if info.status_code != 200:
                log.warning("Google userinfo failed: HTTP %s", info.status_code)
                raise OAuthError("google_profile")
            profile = info.json()
    except httpx.HTTPError as exc:
        log.warning("Google unreachable: %s", exc)
        raise OAuthError("google_unreachable") from exc

    email = (profile.get("email") or "").strip().lower()
    if not email:
        raise OAuthError("google_profile")
    if profile.get("email_verified") is not True:
        # An unverified address could belong to someone else — never link it.
        raise OAuthError("google_unverified")
    return {"email": email, "name": (profile.get("name") or email.split("@")[0])[:128], "sub": profile.get("sub")}
