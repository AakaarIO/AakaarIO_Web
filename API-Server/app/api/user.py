import logging
from datetime import date, datetime, timedelta, timezone
from secrets import token_urlsafe
from typing import Annotated
from uuid import uuid4

from fastapi import BackgroundTasks, Form, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse
from passlib.hash import pbkdf2_sha256 as secure_password
from pyotp import random_base32

from app.core.auth import (
    get_2FA_uri, get_qrcode, hash_otp, new_otp, otp_matches, verify_totp,
)
from app.core.config import limiter
from app.core.deps import CurrentUser, require_self
from app.core.email import send_email
from app.core import google_oauth
from app.core.jwt_utilities import generate_token
from app.forms.user import (
    OtpRequest, OtpVerify, PasswordChange, PasswordReset, TotpCode,
    userLogin, userSignUp,
)
from app.models import SessionDep, get_user, get_user_by_id, normalise_email, register_user
from app.models.user import User
from app.services.outbox import emit

from . import userAPI

log = logging.getLogger("aakaario.api.user")

OTP_TTL = timedelta(minutes=10)
OTP_RESEND_COOLDOWN = timedelta(minutes=1)
OTP_MAX_ATTEMPTS = 5
MAX_FAILED_LOGINS = 10
LOCKOUT = timedelta(minutes=15)
REMEMBER_ME_TTL = timedelta(days=30)

INVALID_LOGIN = {"statusText": "Invalid email or password"}
INVALID_CODE = "Invalid or expired code"
GENERIC_OTP_SENT = {"message": "If an account exists for that email, a code has been sent"}

# A real pbkdf2 hash of a random value, verified on the unknown-user path so a
# missing account takes as long to reject as a wrong password.
_DUMMY_HASH = secure_password.hash(uuid4().hex)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(value: datetime | None) -> datetime | None:
    """SQLite hands back naive datetimes; everything here is UTC."""
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _issue_token(user: User, *, remember_me: bool = False) -> str:
    return generate_token(
        {"uid": str(user.uid), "email": user.email},
        REMEMBER_ME_TTL if remember_me else None,
        token_version=user.token_version or 0,
    )


def _session_body(user: User, token: str) -> dict:
    return {
        "token": token,
        "uid": str(user.uid),
        "email": user.email,
        "fullname": user.fullname,
        "plan": user.plan,
        "isAdmin": bool(user.is_admin),
        "emailVerified": bool(user.email_verified),
    }


# ── signup / login ─────────────────────────────────────────────────────────
@userAPI.post('/auth/signup')
@limiter.limit("5/minute")
def signup(request: Request, data: Annotated[userSignUp, Form()], session: SessionDep):
    user = User(
        uid=uuid4(),
        fullname=data.fullname,
        email=normalise_email(data.email),
        twoFA_secret=random_base32(),
        password=secure_password.hash(data.password),
    )
    session.add(user)
    # IP-01: the Lead upsert in Orion. Committed together with the user row.
    emit(session, "user.registered", tenant_key=str(user.uid), subject=("user", str(user.uid)),
         payload={"email": user.email, "fullname": user.fullname, "plan": user.plan,
                  "credits": user.credits})
    stats, msg = register_user(user, session)
    if stats != 200:
        return JSONResponse(status_code=stats, content={"message": msg})

    return JSONResponse(status_code=200, content=_session_body(user, _issue_token(user)))


@userAPI.post('/auth/login')
@limiter.limit("10/minute")
def login(request: Request, data: Annotated[userLogin, Form()], session: SessionDep):
    user: User | None = get_user(data.email, session)

    if user is None:
        secure_password.verify(data.password, _DUMMY_HASH)
        # Same status and body as a wrong password: no account enumeration.
        return JSONResponse(status_code=401, content=INVALID_LOGIN)

    locked = _aware(user.locked_until)
    if locked and locked > _now():
        return JSONResponse(status_code=429, content={
            "statusText": "Too many failed sign-in attempts. Try again in a few minutes."})

    def _fail(body: dict = INVALID_LOGIN) -> JSONResponse:
        user.failed_logins = (user.failed_logins or 0) + 1
        if user.failed_logins >= MAX_FAILED_LOGINS:
            user.locked_until = _now() + LOCKOUT
            user.failed_logins = 0
        session.add(user)
        session.commit()
        return JSONResponse(status_code=401, content=body)

    if not secure_password.verify(data.password, user.password):
        return _fail()

    if user.is_2FA_enabled:
        if not data.totp_code:
            # Password was right; ask for the second factor without counting a failure.
            return JSONResponse(status_code=401, content={
                "statusText": "Enter the 6-digit code from your authenticator app",
                "requires_2fa": True})
        if not verify_totp(user, data.totp_code):
            return _fail({"statusText": "Invalid authentication code", "requires_2fa": True})

    user.failed_logins = 0
    user.locked_until = None
    today = date.today()
    if user.last_active_on != today:
        # IP-04, pre-aggregated: one event per user per day, never one per login.
        user.last_active_on = today
        emit(session, "user.active", tenant_key=str(user.uid), subject=("user", str(user.uid)),
             payload={"day": today.isoformat()})
    session.add(user)
    session.commit()
    session.refresh(user)

    return JSONResponse(status_code=200, content=_session_body(
        user, _issue_token(user, remember_me=data.remember_me)))


@userAPI.get('/auth/me')
def me(current: CurrentUser, session: SessionDep):
    user = get_user_by_id(current["uid"], session)
    if user is None:
        raise HTTPException(status_code=401, detail="Unauthorized")
    return {
        "uid": str(user.uid), "email": user.email, "fullname": user.fullname,
        "plan": user.plan, "credits": user.credits, "isAdmin": bool(user.is_admin),
        "emailVerified": bool(user.email_verified), "twoFactorEnabled": bool(user.is_2FA_enabled),
    }


@userAPI.post('/auth/logout-all')
def logout_all(current: CurrentUser, session: SessionDep):
    """Revoke every token issued so far for this account."""
    user = get_user_by_id(current["uid"], session)
    if user is None:
        raise HTTPException(status_code=401, detail="Unauthorized")
    user.token_version = (user.token_version or 0) + 1
    session.add(user)
    session.commit()
    return {"message": "Signed out of all sessions"}


# ── Continue with Google (OAuth 2.0) ───────────────────────────────────────
# See app/core/google_oauth.py for the flow (state check, verified email only).
# Errors bounce back to the login page as ?error=<code>; success lands on
# /auth/callback#token=… (a fragment, so the token never reaches server logs).
@userAPI.get('/auth/google')
@limiter.limit("10/minute")
def google_login(request: Request):
    if not google_oauth.is_configured():
        return RedirectResponse(google_oauth.frontend('/login?error=google_not_configured'), status_code=302)
    return RedirectResponse(google_oauth.authorization_url(request.session), status_code=302)


@userAPI.get('/auth/google/callback')
@limiter.limit("10/minute")
async def google_callback(request: Request, session: SessionDep, code: str | None = None,
                          state: str | None = None, error: str | None = None):
    def back(err: str) -> RedirectResponse:
        return RedirectResponse(google_oauth.frontend(f'/login?error={err}'), status_code=302)

    if error:  # the user cancelled on Google's screen, or Google refused
        request.session.pop(google_oauth.STATE_KEY, None)
        return back('google_cancelled')
    try:
        google_oauth.check_state(request.session, state)
        if not code:
            return back('google_exchange')
        profile = await google_oauth.fetch_profile(code)
    except google_oauth.OAuthError as err:
        return back(err.code)

    # Find the account by its (verified) Google email, or create one. New
    # accounts get a random, unusable password: they sign in with Google.
    email = normalise_email(profile['email'])
    user: User | None = get_user(email, session)
    created = False
    if user is None:
        user = User(
            uid=uuid4(),
            fullname=profile['name'],
            email=email,
            twoFA_secret=random_base32(),
            password=secure_password.hash(token_urlsafe(32)),
            email_verified=True,  # Google verified it
        )
        session.add(user)
        # Same as password signup: the account reaches the CRM as a lead.
        emit(session, "user.registered", tenant_key=str(user.uid), subject=("user", str(user.uid)),
             payload={"email": user.email, "fullname": user.fullname, "plan": user.plan,
                      "credits": user.credits, "provider": "google"})
        stats, _msg = register_user(user, session)
        if stats != 200:
            return back('google_account')
        created = True
    else:
        locked = _aware(user.locked_until)
        if locked and locked > _now():
            return back('account_locked')
        if user.is_2FA_enabled:
            # Google proves the email, not the second factor the owner turned on.
            return back('google_2fa_required')

    return RedirectResponse(
        google_oauth.frontend(f"/auth/callback#token={_issue_token(user)}&uid={user.uid}&new={'1' if created else '0'}"),
        status_code=302,
    )


# ── two-factor ─────────────────────────────────────────────────────────────
@userAPI.get('/auth/2fa/{uid}')
@limiter.limit('3/minute')
def init2FA(request: Request, uid: str, session: SessionDep, current: CurrentUser):
    # 2FA enrolment must be authenticated AND restricted to the account owner,
    # and the raw TOTP seed is never echoed in the JSON body.
    require_self(current, uid)

    user = get_user_by_id(uid, session)
    if user is None:
        return JSONResponse(status_code=404, content={"statusText": "User not found"})
    if user.is_2FA_enabled:
        # Re-showing the seed would let a stolen session clone the authenticator.
        return JSONResponse(status_code=409, content={"statusText": "Two-factor is already enabled"})
    if not user.twoFA_secret:
        user.twoFA_secret = random_base32()
        session.add(user)
        session.commit()

    stats, qr_code = get_qrcode(data=get_2FA_uri(user))
    return JSONResponse(status_code=stats, content={"data": qr_code})


@userAPI.post('/auth/2fa/{uid}')
@limiter.limit('5/minute')
def verify2FA(request: Request, uid: str, body: TotpCode, session: SessionDep, current: CurrentUser):
    require_self(current, uid)

    user = get_user_by_id(uid, session)
    if user is None or not verify_totp(user, body.code):
        return JSONResponse(status_code=401, content={"statusText": "Invalid 2FA code"})

    if not user.is_2FA_enabled:
        user.is_2FA_enabled = True
        emit(session, "user.2fa_enabled", tenant_key=str(user.uid),
             subject=("user", str(user.uid)), payload={})
        session.add(user)
        session.commit()

    return JSONResponse(status_code=200, content={
        "statusText": "2FA verified",
        "redirect": "/dashboard"
    })


@userAPI.delete('/auth/2fa/{uid}')
@limiter.limit('5/minute')
def disable2FA(request: Request, uid: str, body: TotpCode, session: SessionDep, current: CurrentUser):
    """Switching 2FA off requires a valid current code, not just a session."""
    require_self(current, uid)
    user = get_user_by_id(uid, session)
    if user is None or not user.is_2FA_enabled or not verify_totp(user, body.code):
        return JSONResponse(status_code=401, content={"statusText": "Invalid 2FA code"})
    user.is_2FA_enabled = False
    user.twoFA_secret = random_base32()  # a fresh seed for any future enrolment
    session.add(user)
    session.commit()
    return {"statusText": "2FA disabled"}


# ── one-time codes, email verification, password reset ─────────────────────
def _deliver_otp(email: str, otp: str, purpose: str) -> None:
    subject = "Reset your AakaarIO password" if purpose == "reset_password" else "Your AakaarIO code"
    try:
        send_email(email, subject, f"Your code is {otp}. It expires in 10 minutes.\n\n"
                                   "If you did not request this, you can ignore this email.")
    except Exception as e:  # noqa: BLE001 - logged, never returned to the client
        log.error("OTP email delivery failed: %s", type(e).__name__)


@userAPI.post('/auth/send-otp')
@limiter.limit("5/minute")
def send_otp(request: Request, body: OtpRequest, background: BackgroundTasks, session: SessionDep):
    user = get_user(body.email, session)
    # Identical response whether or not the account exists (no enumeration),
    # and SMTP runs after the response so timing does not leak it either.
    if user is None:
        return JSONResponse(status_code=200, content=GENERIC_OTP_SENT)

    expires = _aware(user.code_expires_at)
    if expires is not None and _now() < expires - OTP_TTL + OTP_RESEND_COOLDOWN:
        return JSONResponse(status_code=200, content=GENERIC_OTP_SENT)

    otp = new_otp()
    user.verification_code = hash_otp(otp)
    user.code_expires_at = _now() + OTP_TTL
    user.code_purpose = body.purpose
    user.code_attempts = 0
    session.add(user)
    session.commit()

    background.add_task(_deliver_otp, user.email, otp, body.purpose)
    return JSONResponse(status_code=200, content=GENERIC_OTP_SENT)


def _consume_code(user: User | None, code: str, purpose: str, session) -> bool:
    """
    Check a code for `purpose`, enforcing expiry and a per-code attempt cap (a
    6-digit code is otherwise brute-forceable across many IPs). The code is
    single-use and is burned after OTP_MAX_ATTEMPTS wrong guesses.
    """
    if user is None or not user.verification_code or user.code_purpose != purpose:
        return False
    expires = _aware(user.code_expires_at)
    if expires is None or _now() > expires:
        return False

    if not otp_matches(user.verification_code, code):
        user.code_attempts = (user.code_attempts or 0) + 1
        if user.code_attempts >= OTP_MAX_ATTEMPTS:
            user.verification_code = None
            user.code_expires_at = None
            user.code_purpose = None
        session.add(user)
        session.commit()
        return False

    user.verification_code = None
    user.code_expires_at = None
    user.code_purpose = None
    user.code_attempts = 0
    return True


@userAPI.post('/auth/verify-otp')
@limiter.limit("10/minute")
def verify_otp(request: Request, body: OtpVerify, session: SessionDep):
    user = get_user(body.email, session)
    if not _consume_code(user, body.code, "verify_email", session):
        raise HTTPException(status_code=400, detail=INVALID_CODE)

    assert user is not None
    if not user.email_verified:
        user.email_verified = True
        # IP-02: Lead -> qualified.
        emit(session, "user.email_verified", tenant_key=str(user.uid),
             subject=("user", str(user.uid)), payload={})
    session.add(user)
    session.commit()
    return JSONResponse(status_code=200, content={"message": "Email verified"})


@userAPI.post('/auth/reset-password')
@limiter.limit("10/minute")
def reset_password(request: Request, body: PasswordReset, session: SessionDep):
    user = get_user(body.email, session)
    if not _consume_code(user, body.code, "reset_password", session):
        raise HTTPException(status_code=400, detail=INVALID_CODE)

    assert user is not None
    user.password = secure_password.hash(body.new_password)
    user.token_version = (user.token_version or 0) + 1   # revoke old sessions
    user.failed_logins = 0
    user.locked_until = None
    user.email_verified = True  # they proved control of the inbox
    session.add(user)
    session.commit()
    return JSONResponse(status_code=200, content={"message": "Password updated. Please sign in."})


@userAPI.post('/auth/change-password')
@limiter.limit("5/minute")
def change_password(request: Request, body: PasswordChange, current: CurrentUser, session: SessionDep):
    user = get_user_by_id(current["uid"], session)
    if user is None or not secure_password.verify(body.current_password, user.password):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    user.password = secure_password.hash(body.new_password)
    user.token_version = (user.token_version or 0) + 1
    session.add(user)
    session.commit()
    session.refresh(user)
    # The caller's token is now revoked too; hand back a fresh one.
    return JSONResponse(status_code=200, content=_session_body(user, _issue_token(user)))


@userAPI.delete('/auth/account')
@limiter.limit("3/minute")
def delete_account(request: Request, body: PasswordChange, current: CurrentUser, session: SessionDep):
    """
    Right to erasure. Re-authenticates with the password (body.current_password;
    body.new_password must repeat it as a confirmation). Emits user.deleted so
    Orion erases the CRM record and tombstones the lakehouse rows (IP-06).
    """
    user = get_user_by_id(current["uid"], session)
    if (user is None or body.new_password != body.current_password
            or not secure_password.verify(body.current_password, user.password)):
        raise HTTPException(status_code=400, detail="Password is incorrect")
    uid = str(user.uid)
    emit(session, "user.deleted", tenant_key=uid, subject=("user", uid), payload={})
    session.delete(user)
    session.commit()
    return {"message": "Account deleted"}
