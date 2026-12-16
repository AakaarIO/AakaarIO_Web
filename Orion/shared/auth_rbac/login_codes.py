"""Password sign-in, step two: a 6-digit code sent to the person's email.

How the holes are closed:

* The code is only sent after the password is right, so nobody can flood an
  inbox by typing someone's address. Wrong password, unknown email and a
  blocked account all fail the same way (and take the same time).
* Only hashes are stored. The browser holds a random 256-bit challenge; the
  database keeps its sha256 and an HMAC of the code bound to it, so a
  database leak gives neither the code nor a usable challenge.
* Five wrong codes burn the challenge (6 digits: a 5-in-a-million guess).
  Codes expire after 10 minutes, work once, and a new code cancels every
  older one for that email.
* Resends wait 30 seconds and are capped per email per 15 minutes. The
  limits are counted in the database, so they hold across every server.
* The code opens only the accounts the password opened, and only while
  their token_version is unchanged: a password change, "sign out
  everywhere" or a blocked account in the meantime voids it.
* The code is never returned by the API and never logged in production.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import logging
import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from shared.audit.service import AuditService
from shared.auth_rbac import levels
from shared.auth_rbac.password import verify_password
from shared.auth_rbac.service import _DUMMY_HASH, AuthenticationError, AuthService, TokenPair
from shared.config.settings import get_settings
from shared.db.models.login_code import LoginCode
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.notifications import templates
from shared.notifications.email import email_ready, send

log = logging.getLogger("orion.auth")

_MAX_ACCOUNTS = 20


class CodeError(Exception):
    """The code or challenge is wrong, used, expired or void."""

    def __init__(self, message: str, *, remaining: int | None = None) -> None:
        super().__init__(message)
        self.remaining = remaining


class TooSoonError(Exception):
    def __init__(self, retry_after: int) -> None:
        super().__init__("wait before asking for another code")
        self.retry_after = retry_after


class EmailUnavailableError(Exception):
    """No way to deliver the code (email isn't set up in a deployed environment)."""


@dataclass(frozen=True, slots=True)
class Started:
    challenge: str
    email_hint: str
    expires_in: int
    resend_in: int


@dataclass(frozen=True, slots=True)
class Choice:
    workspace_id: uuid.UUID
    name: str
    level_name: str


def _now() -> datetime:
    return datetime.now(UTC)


def _sha(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def _code_hash(challenge: str, code: str) -> str:
    key = get_settings().jwt_secret.get_secret_value().encode()
    return hmac.new(key, f"login-code:{challenge}:{code}".encode(), hashlib.sha256).hexdigest()


def email_hint(email: str) -> str:
    """n***@acme.com: enough to recognise, not enough to harvest."""
    local, _, domain = email.partition("@")
    return f"{local[:1]}***@{domain}" if domain else "your email"


async def issue(
    session: AsyncSession,
    *,
    email: str,
    purpose: str,
    accounts: dict[str, int],
    payload: dict[str, str] | None,
    ip: str | None,
    workspace: str | None = None,
) -> Started:
    """Create a fresh code for `email` and send it. Raises TooSoonError or
    EmailUnavailableError. Older open codes for the same purpose stop working."""
    settings = get_settings()
    now = _now()
    window = now - timedelta(seconds=settings.login_lockout_seconds)
    # The resend wait is per kind of code (a join code must not hold up the
    # first sign-in); the cap counts every code sent to the address.
    recent = (
        await session.execute(
            select(
                func.count(),
                func.max(LoginCode.created_at).filter(LoginCode.purpose == purpose),
            ).where(LoginCode.email == email, LoginCode.created_at >= window)
        )
    ).one()
    sent, last = int(recent[0] or 0), recent[1]
    if last is not None:
        wait = settings.login_code_resend_seconds - int((now - last).total_seconds())
        if wait > 0:
            raise TooSoonError(wait)
    if sent >= settings.login_code_max_sends:
        raise TooSoonError(settings.login_lockout_seconds)

    # Only the newest code works.
    await session.execute(
        update(LoginCode)
        .where(
            LoginCode.email == email,
            LoginCode.purpose == purpose,
            LoginCode.used_at.is_(None),
        )
        .values(used_at=now)
    )
    challenge = secrets.token_urlsafe(32)
    code = f"{secrets.randbelow(1_000_000):06d}"
    session.add(
        LoginCode(
            challenge_hash=_sha(challenge),
            email=email,
            code_hash=_code_hash(challenge, code),
            accounts=accounts,
            purpose=purpose,
            payload=payload,
            expires_at=now + timedelta(seconds=settings.login_code_ttl_seconds),
            ip=(ip or "")[:64] or None,
            created_at=now,
        )
    )
    await session.flush()

    minutes = max(1, settings.login_code_ttl_seconds // 60)
    if email_ready():
        message = templates.code(code=code, minutes=minutes, purpose=purpose, workspace=workspace)
        try:
            await asyncio.to_thread(send, email, message)
        except Exception as exc:
            log.warning("code email failed: %s", type(exc).__name__)
            raise EmailUnavailableError("couldn't send the email") from exc
    elif settings.environment in ("local", "test"):
        # No mail server on a developer machine: show it in the server log only.
        log.warning("ORION %s code for %s: %s (local only, no email set up)", purpose, email, code)
    else:
        raise EmailUnavailableError("email isn't set up")
    return Started(
        challenge=challenge,
        email_hint=email_hint(email),
        expires_in=settings.login_code_ttl_seconds,
        resend_in=settings.login_code_resend_seconds,
    )


async def check(session: AsyncSession, *, challenge: str, code: str, purpose: str) -> LoginCode:
    """The open code row behind this challenge, if `code` is right. Locked for
    update. A wrong code is counted and committed before CodeError is raised,
    so the attempt sticks even though the request fails."""
    settings = get_settings()
    row = (
        await session.execute(
            select(LoginCode)
            .where(LoginCode.challenge_hash == _sha(challenge), LoginCode.purpose == purpose)
            .with_for_update()
        )
    ).scalar_one_or_none()
    now = _now()
    if row is None or row.used_at is not None or row.expires_at <= now:
        raise CodeError("This code has expired or was already used. Ask for a new one.")
    if row.attempts >= settings.login_code_max_attempts:
        row.used_at = now
        await session.commit()
        raise CodeError("Too many wrong codes. Ask for a new one.")
    if not hmac.compare_digest(row.code_hash, _code_hash(challenge, code)):
        row.attempts += 1
        left = settings.login_code_max_attempts - row.attempts
        if left <= 0:
            row.used_at = now
        await session.commit()
        if left <= 0:
            raise CodeError("Too many wrong codes. Ask for a new one.")
        raise CodeError("That code isn't right.", remaining=left)
    return row


async def burn(session: AsyncSession, row: LoginCode, message: str) -> CodeError:
    """Use the code up for good and give back the error to raise."""
    row.used_at = _now()
    await session.commit()
    return CodeError(message)


async def start(session: AsyncSession, *, email: str, password: str, ip: str | None) -> Started:
    """Check the password; on success email a fresh code. Raises
    AuthenticationError (wrong password, unknown or blocked), TooSoonError,
    or EmailUnavailableError."""
    email = email.strip().lower()
    rows = (
        await session.execute(
            select(User).where(User.email == email, User.is_active.is_(True)).limit(_MAX_ACCOUNTS)
        )
    ).scalars()
    opened = [u for u in rows.all() if verify_password(password, u.hashed_password)]
    if not opened:
        verify_password(password, _DUMMY_HASH)  # same time as a real check
        raise AuthenticationError("invalid credentials")

    started = await issue(
        session,
        email=email,
        purpose="login",
        accounts={str(u.id): int(u.token_version or 0) for u in opened},
        payload=None,
        ip=ip,
    )
    for user in opened:
        await AuditService(session, user.workspace_id).record(
            action="user.login_code_sent",
            entity_type="user",
            entity_id=user.id,
            actor_id=user.id,
            after={"ip": ip},
        )
    return started


async def verify(
    session: AsyncSession,
    *,
    challenge: str,
    code: str,
    workspace_id: uuid.UUID | None,
) -> tuple[User, TokenPair] | list[Choice]:
    """The account this code opens, with fresh tokens, or the workspaces to
    choose from when the password opened several (nothing is used up then).

    A wrong code is counted and committed before CodeError is raised, so the
    attempt sticks even though the request fails."""
    row = await check(session, challenge=challenge, code=code, purpose="login")
    now = _now()

    # Still the same accounts, still active, nothing revoked since the password check.
    ids = [uuid.UUID(k) for k in row.accounts]
    users = (
        (
            await session.execute(
                select(User).where(
                    User.id.in_(ids), User.is_active.is_(True), User.email == row.email
                )
            )
        )
        .scalars()
        .all()
    )
    valid = [u for u in users if int(u.token_version or 0) == row.accounts.get(str(u.id))]
    if not valid:
        raise await burn(session, row, "This sign-in is no longer valid. Start again.")

    if workspace_id is None and len(valid) > 1:
        rows = await session.execute(
            select(Workspace.id, Workspace.name).where(
                Workspace.id.in_([u.workspace_id for u in valid])
            )
        )
        names: dict[uuid.UUID, str] = {ws.id: ws.name for ws in rows.all()}
        return sorted(
            (
                Choice(
                    workspace_id=u.workspace_id,
                    name=names.get(u.workspace_id, "Workspace"),
                    level_name=levels.LEVEL_NAMES[u.level],
                )
                for u in valid
            ),
            key=lambda c: c.name.lower(),
        )

    user = (
        valid[0]
        if workspace_id is None
        else next((u for u in valid if u.workspace_id == workspace_id), None)
    )
    if user is None:
        raise CodeError("Choose one of the workspaces shown.")

    row.used_at = now
    tokens = AuthService.issue_tokens(user)
    await AuditService(session, user.workspace_id).record(
        action="user.authenticated",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        after={"email": user.email, "method": "password+email_code"},
    )
    return user, tokens


__all__ = [
    "Choice",
    "CodeError",
    "EmailUnavailableError",
    "Started",
    "TooSoonError",
    "burn",
    "check",
    "email_hint",
    "issue",
    "start",
    "verify",
]
