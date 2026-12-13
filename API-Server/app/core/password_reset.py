# app/core/password_reset.py
#
# "Forgot password" and "change password", done safely:
#
#   request(email)        always the same answer, so nobody can learn which
#                         emails have accounts. For a real account (not on
#                         cooldown): cancel earlier requests, email a 6-digit
#                         code valid for CODE_TTL. Only an HMAC of the code is kept.
#   verify(email, code)   at most MAX_ATTEMPTS tries per code; a right code
#                         gives a reset token valid for TOKEN_TTL (HMAC kept)
#   reset(token, pw)      the token works once; the password must meet the
#                         sign-up policy and differ from the current one
#   change(user, cur, pw) a signed-in user changes it with their current one
#
# Every failure is a PasswordError with a message written for the person.

from __future__ import annotations

import hashlib
import hmac
import logging
import re
import secrets
from datetime import datetime, timedelta

from passlib.hash import pbkdf2_sha256 as secure_password
from sqlalchemy import func
from sqlmodel import Session, select

from app.core import dblock
from app.core.config import SECRET_KEY
from app.core.jwt_utilities import generate_token, revoke_all_tokens
from app.models.user import PasswordReset, User

log = logging.getLogger("aakaario.auth.reset")

CODE_TTL = timedelta(minutes=10)
TOKEN_TTL = timedelta(minutes=15)
RESEND_AFTER = timedelta(seconds=60)
MAX_ATTEMPTS = 5
# Length is the only rule; the forms show how strong a password is but don't demand
# a mix of characters. Sign-up, reset and change share this (UI-Server/lib/password.js).
MIN_LENGTH, MAX_LENGTH = 8, 128
POLICY_TEXT = f"Use at least {MIN_LENGTH} characters."
TOO_LONG_TEXT = f"Use at most {MAX_LENGTH} characters."
GENERIC = "If an account exists for that email, we've sent a 6-digit code. It expires in 10 minutes."


class PasswordError(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


def _mac(*parts: str) -> str:
    return hmac.new(str(SECRET_KEY).encode(), "|".join(parts).encode(), hashlib.sha256).hexdigest()


def _norm(email: str) -> str:
    return (email or "").strip().lower()


def _find_user(session: Session, email: str) -> User | None:
    """Accounts are keyed by the email as typed at sign-up; match it case-insensitively."""
    exact = session.get(User, email.strip())
    if exact:
        return exact
    # An exact, case-insensitive comparison — not ILIKE, where a "%" or "_" in the
    # typed address would match other accounts (security review F24).
    return session.exec(select(User).where(func.lower(User.email) == _norm(email))).first()


def check_policy(password: str) -> None:
    password = password or ""
    if len(password) > MAX_LENGTH:
        raise PasswordError("WEAK_PASSWORD", TOO_LONG_TEXT, 422)
    if len(password.strip()) < MIN_LENGTH:  # eight spaces are not a password
        raise PasswordError("WEAK_PASSWORD", POLICY_TEXT, 422)


def request(session: Session, email: str, send) -> dict:
    """send(to, subject, body) delivers the email. Returns the same answer for every email."""
    out = {"message": GENERIC, "resend_after": int(RESEND_AFTER.total_seconds()), "expires_in": int(CODE_TTL.total_seconds())}
    user = _find_user(session, email)
    if user is None:
        _mac(_norm(email), "000000")  # comparable work for unknown emails
        return out
    key = _norm(user.email)
    # one request at a time per email: rapid clicks / two tabs can't both pass the cooldown
    dblock.lock(session, f"pwreset:{key}", PasswordReset.__tablename__)
    now = datetime.now()
    latest = session.exec(select(PasswordReset).where(PasswordReset.email == key).order_by(PasswordReset.created_at.desc())).first()  # type: ignore[attr-defined]
    if latest and not latest.cancelled and latest.used_at is None and now - latest.created_at < RESEND_AFTER:
        session.rollback()  # release the lock
        return out  # cooldown — the earlier code is still valid
    for old in session.exec(select(PasswordReset).where(PasswordReset.email == key, PasswordReset.used_at.is_(None), PasswordReset.cancelled == False)).all():  # type: ignore[union-attr]  # noqa: E712
        old.cancelled = True
        session.add(old)
    code = f"{secrets.randbelow(1_000_000):06d}"
    session.add(PasswordReset(email=key, code_hash=_mac(key, code), created_at=now, expires_at=now + CODE_TTL))
    session.commit()
    try:
        send(user.email, "Your AakaarIO password reset code",
             f"Hi {user.fullname or 'there'},\n\nYour code to reset your AakaarIO password is {code}.\n"
             f"It expires in {int(CODE_TTL.total_seconds() // 60)} minutes and works once.\n\n"
             "If you didn't ask to reset your password, ignore this email — your password stays the same.\n")
    except Exception:  # noqa: BLE001
        log.exception("password reset email to %s failed", key)
        raise PasswordError("EMAIL_FAILED", "We couldn't send the email right now. Please try again in a few minutes.", 503)
    return out


def _active(session: Session, key: str) -> PasswordReset | None:
    r = session.exec(select(PasswordReset).where(PasswordReset.email == key, PasswordReset.cancelled == False, PasswordReset.used_at.is_(None))  # noqa: E712
                     .order_by(PasswordReset.created_at.desc())).first()  # type: ignore[attr-defined]
    return r


def verify(session: Session, email: str, code: str) -> dict:
    key = _norm(email)
    code = (code or "").strip()
    if not re.fullmatch(r"\d{6}", code):
        raise PasswordError("BAD_CODE", "Enter the 6-digit code from the email.")
    r = _active(session, key)
    invalid = PasswordError("INVALID_CODE", "That code is invalid or has expired. Request a new one.")
    if r is None or datetime.now() > r.expires_at:
        raise invalid
    if r.attempts >= MAX_ATTEMPTS:
        raise PasswordError("TOO_MANY_ATTEMPTS", "Too many wrong codes. Request a new one.", 429)
    if not hmac.compare_digest(r.code_hash, _mac(key, code)):
        r.attempts += 1
        session.add(r)
        session.commit()
        left = MAX_ATTEMPTS - r.attempts
        if left <= 0:
            raise PasswordError("TOO_MANY_ATTEMPTS", "Too many wrong codes. Request a new one.", 429)
        raise PasswordError("WRONG_CODE", f"That code isn't right. {left} attempt{'s' if left != 1 else ''} left.")
    token = secrets.token_urlsafe(32)
    r.verified_at, r.token_hash, r.token_expires_at = datetime.now(), _mac("token", token), datetime.now() + TOKEN_TTL
    session.add(r)
    session.commit()
    return {"reset_token": token, "expires_in": int(TOKEN_TTL.total_seconds())}


def reset(session: Session, token: str, password: str) -> dict:
    r = session.exec(select(PasswordReset).where(PasswordReset.token_hash == _mac("token", token or ""))).first() if token else None
    if r is None or r.cancelled or r.used_at is not None or not r.token_expires_at or datetime.now() > r.token_expires_at:
        raise PasswordError("INVALID_TOKEN", "This reset link has expired or was already used. Start again.", 400)
    check_policy(password)
    user = _find_user(session, r.email)
    if user is None:
        raise PasswordError("INVALID_TOKEN", "This reset link has expired or was already used. Start again.", 400)
    if secure_password.verify(password, user.password):
        raise PasswordError("SAME_PASSWORD", "That's your current password — choose a new one.", 422)
    user.password = secure_password.hash(password)
    user.email_verified = True  # the reset code went to this inbox
    revoke_all_tokens(session, user)  # sign out everywhere (security review F8)
    r.used_at = datetime.now()
    session.add(user)
    session.add(r)
    for other in session.exec(select(PasswordReset).where(PasswordReset.email == r.email, PasswordReset.used_at.is_(None), PasswordReset.id != r.id)).all():  # type: ignore[union-attr]
        other.cancelled = True
        session.add(other)
    session.commit()
    log.info("password reset for %s", r.email)
    return {"message": "Your password has been changed. Sign in with your new password.", "email": user.email}


def change(session: Session, uid: str, current: str, password: str) -> dict:
    from app.models import get_user_by_id

    user = get_user_by_id(uid, session)
    if user is None:
        raise PasswordError("NOT_FOUND", "We couldn't find your account. Sign in again.", 404)
    if not secure_password.verify(current or "", user.password):
        raise PasswordError("WRONG_PASSWORD", "Your current password isn't right. If you signed up with Google, use “Forgot password” to set one.", 401)
    check_policy(password)
    if secure_password.verify(password, user.password):
        raise PasswordError("SAME_PASSWORD", "That's your current password — choose a new one.", 422)
    user.password = secure_password.hash(password)
    revoke_all_tokens(session, user)  # every other session ends (security review F8)
    session.add(user)
    session.commit()
    # A fresh token, so the session that made the change stays signed in.
    return {"message": "Your password has been changed.", "token": generate_token({"uid": str(user.uid), "email": user.email})}
