"""Personal Join links for meeting emails and calendar invites.

The Join link in a meeting email used to be the meeting's own Meet or Zoom
address, so joining from the email was never counted. Now each recipient's
email carries a link to ORION's /meet page, signed for that person and that
meeting: it counts the join, opens the call, and counts the time while the
page stays open, like the Join button inside ORION. No sign-in is needed:
the signature is the proof of who it is, and it only works for this meeting.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from urllib.parse import quote

import jwt

from shared.auth_rbac.keys import token_key
from shared.config.settings import get_settings

PURPOSE = "meeting_join"
#: A link keeps working this long after the meeting's planned end (it may be
#: moved, or run over); the attendance rules still decide what counts.
VALID_AFTER_END = timedelta(days=7)


class BadMeetingLink(ValueError):  # noqa: N818 - reads as "bad link", not an error class name
    """The link is forged, for another meeting, or too old."""


def join_token(
    *, event_id: uuid.UUID, user_id: uuid.UUID, workspace_id: uuid.UUID, end_at: datetime
) -> str:
    s = get_settings()
    claims = {
        "type": PURPOSE,
        "sub": str(user_id),
        "ws": str(workspace_id),
        "ev": str(event_id),
        "iat": datetime.now(UTC),
        "exp": end_at + VALID_AFTER_END,
    }
    key = token_key(s.jwt_secret.get_secret_value(), s.jwt_algorithm)
    return jwt.encode(claims, key, algorithm=s.jwt_algorithm)


def read_token(token: str, event_id: uuid.UUID) -> tuple[uuid.UUID, uuid.UUID]:
    """(user id, workspace id) the link was made for, if it is a good link for this meeting."""
    s = get_settings()
    try:
        key = token_key(s.jwt_secret.get_secret_value(), s.jwt_algorithm)
        claims = jwt.decode(token, key, algorithms=[s.jwt_algorithm])
    except jwt.ExpiredSignatureError as exc:
        raise BadMeetingLink("This join link has expired") from exc
    except jwt.PyJWTError as exc:
        raise BadMeetingLink("This join link isn't valid") from exc
    if claims.get("type") != PURPOSE or claims.get("ev") != str(event_id):
        raise BadMeetingLink("This join link isn't for this meeting")
    try:
        return uuid.UUID(claims["sub"]), uuid.UUID(claims["ws"])
    except (KeyError, ValueError) as exc:
        raise BadMeetingLink("This join link isn't valid") from exc


def join_url(
    base: str, *, event_id: uuid.UUID, user_id: uuid.UUID, workspace_id: uuid.UUID, end_at: datetime
) -> str:
    token = join_token(event_id=event_id, user_id=user_id, workspace_id=workspace_id, end_at=end_at)
    # after "#": never sent to a server or in a Referer, wiped from the address bar on arrival
    return f"{base.rstrip('/')}/meet/{event_id}#t={quote(token, safe='')}"


__all__ = ["PURPOSE", "BadMeetingLink", "join_token", "join_url", "read_token"]
