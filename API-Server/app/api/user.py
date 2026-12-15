from fastapi import Request, HTTPException
from fastapi.responses import JSONResponse, RedirectResponse

from app.core.jwt_utilities import (
    generate_token, revoke_all_tokens, REMEMBER_ME_TTL, SESSION_TTL,
    generate_2fa_ticket, verify_2fa_ticket,
)
from app.core.config import limiter
from app.core.deps import CurrentUser, require_self
from app.core.email import send_email
from app.core import google_oauth
from app.core import password_reset
from app.services import events
from pydantic import BaseModel, Field, ValidationError
from app.core.auth import (
    get_2FA_uri, get_qrcode,
    verify2FAcode
)

from app.forms.user import (
    userLogin, userSignUp,
)

from app.models.user import User
from app.models import (
    SessionDep, register_user,
    get_user_by_id, get_user, mark_email_verified,
)

from . import userAPI

from uuid import uuid4
from typing import TypeVar
from json import JSONDecodeError
import hmac
from datetime import datetime, timedelta
from secrets import randbelow, token_urlsafe
from pydantic import EmailStr
from pyotp import random_base32
from app.core.totp_secret import reveal, seal as seal_totp
from passlib.hash import pbkdf2_sha256 as secure_password


OTP_TTL = timedelta(minutes=10)
OTP_RESEND_COOLDOWN = timedelta(minutes=1)
OTP_MAX_ATTEMPTS = 5

# Security review F16: unknown and known emails get the same answers, so these
# endpoints can't be used to find out who has an account. A dummy hash check
# keeps the timing of "no such account" close to "wrong password".
_DUMMY_HASH = secure_password.hash(token_urlsafe(16))
BAD_LOGIN = {"statusText": "Invalid email or password"}
OTP_SENT = {"message": "If that email has an account, a code is on its way."}
# One answer for an unknown email, a wrong, expired or burned code (F16) — and
# it still tells a real user how to recover.
BAD_OTP = "That code isn't valid. Check it, or request a new code."

AuthForm = TypeVar("AuthForm", bound=BaseModel)


async def _read_auth_data(request: Request, schema: type[AuthForm], *, message: str) -> AuthForm:
    """Accept browser form posts and conventional JSON API requests safely.

    FastAPI's default form validation error includes the received request body.
    Authentication requests can contain a password, so return a compact error
    with only the invalid field names instead.
    """
    try:
        if "application/json" in request.headers.get("content-type", "").lower():
            payload = await request.json()
        else:
            payload = dict(await request.form())
    except (JSONDecodeError, UnicodeDecodeError, ValueError):
        raise HTTPException(status_code=422, detail={"message": message, "fields": []})

    if not isinstance(payload, dict):
        raise HTTPException(status_code=422, detail={"message": message, "fields": []})

    try:
        return schema.model_validate(payload)
    except ValidationError as exc:
        fields = sorted({str(error["loc"][-1]) for error in exc.errors() if error.get("loc")})
        raise HTTPException(status_code=422, detail={"message": message, "fields": fields})


@userAPI.post('/auth/signup')
@limiter.limit("5/minute")
async def signup(request: Request, session: SessionDep):
    data = await _read_auth_data(
        request, userSignUp,
        message="Provide a full name, a valid email address, and a password.",
    )
    try:
        password_reset.check_policy(data.password)  # the same rule as reset and change
    except password_reset.PasswordError as e:
        return _pw_error(e)
    user: User = User(
        uid=uuid4(),
        fullname=data.fullname,
        email=data.email,
        twoFA_secret=seal_totp(random_base32()),
        password=secure_password.hash(data.password),
    )
    events.user_registered(session, user.uid, email=user.email, fullname=user.fullname)  # commits with the user
    stats, msg = register_user(user, session)
    if stats==200:
        token: str = generate_token(
            {
                "uid": str(user.uid), 
                "email": user.email,
            }
        )
        return JSONResponse(status_code=stats, content={
            "token": token, "uid": str(user.uid)
        })

    return JSONResponse(status_code=stats, content={"message": msg})


@userAPI.post('/auth/login')
@limiter.limit("5/minute")
async def login(request: Request, session: SessionDep):
    data = await _read_auth_data(
        request, userLogin,
        message="Provide a valid email address and password.",
    )
    user: User|None = get_user(data.email, session)
    if user is None:
        secure_password.verify(data.password, _DUMMY_HASH)
        return JSONResponse(status_code=401, content=BAD_LOGIN)

    if not secure_password.verify(data.password, user.password):
        return JSONResponse(status_code=401, content=BAD_LOGIN)

    # Security review F8: once 2FA is confirmed, a password alone isn't enough.
    if user.twofa_confirmed:
        if not data.totp:
            return JSONResponse(status_code=401, content={"code": "TOTP_REQUIRED", "statusText": "Enter the code from your authenticator app"})
        if not verify2FAcode(str(user.uid), data.totp.strip(), session):
            return JSONResponse(status_code=401, content={"code": "TOTP_INVALID", "statusText": "That code isn't right"})

    events.user_active(session, user.uid)  # at most once a day, for ORION's health score
    session.commit()
    token: str = generate_token(
        {
            "uid": str(user.uid), 
            "email": user.email,
        },
        REMEMBER_ME_TTL if data.remember_me else SESSION_TTL,
    )
    return JSONResponse(status_code=200, content={
        "token": token, "uid": str(user.uid)
    })


@userAPI.post('/auth/logout-all')
@limiter.limit("5/minute")
def logout_everywhere(request: Request, session: SessionDep, current: CurrentUser):
    """Sign out on every device: every token issued so far stops working (F8)."""
    user = get_user_by_id(str(current["uid"]), session)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    revoke_all_tokens(session, user)
    session.commit()
    return JSONResponse(status_code=200, content={"message": "Signed out everywhere."})


# ── Continue with Google (OAuth 2.0) ────────────────────────────────
# See app/core/google_oauth.py for the flow. Errors bounce back to the login
# page as ?error=<code>; success lands on /auth/callback#token=… .
@userAPI.get('/auth/google')
@limiter.limit("10/minute")
def google_login(request: Request):
    if not google_oauth.is_configured():
        return RedirectResponse(google_oauth.frontend('/login?error=google_not_configured'), status_code=302)
    return RedirectResponse(google_oauth.authorization_url(request.session), status_code=302)


@userAPI.get('/auth/google/callback')
@limiter.limit("10/minute")
async def google_callback(request: Request, session: SessionDep, code: str | None = None, state: str | None = None, error: str | None = None):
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
    user: User | None = get_user(profile['email'], session)
    created = False
    if user is None:
        user = User(
            uid=uuid4(),
            fullname=profile['name'],
            email=profile['email'],
            twoFA_secret=seal_totp(random_base32()),
            password=secure_password.hash(token_urlsafe(32)),
            email_verified=True,
        )
        events.user_registered(session, user.uid, email=user.email, fullname=user.fullname, via="google")
        stats, _msg = register_user(user, session)
        if stats != 200:
            return back('google_account')
        created = True
    elif not user.email_verified:
        # A password account nobody ever proved owns this inbox — possibly
        # registered by someone else ahead of the real owner. Google just
        # proved the owner, so that unproven password stops working (they
        # can set their own with "Forgot password").
        user.password = secure_password.hash(token_urlsafe(32))
        mark_email_verified(session, user)
        session.commit()

    # Security review F8: Google proves the email, not the second factor. An
    # account with confirmed 2FA gets a short ticket instead of a session and
    # must finish at POST /auth/google/2fa with a code from its app.
    if user.twofa_confirmed:
        ticket = generate_2fa_ticket(str(user.uid))
        return RedirectResponse(google_oauth.frontend(f"/auth/callback#twofa={ticket}"), status_code=302)

    token: str = generate_token({"uid": str(user.uid), "email": user.email})
    return RedirectResponse(
        google_oauth.frontend(f"/auth/callback#token={token}&uid={user.uid}&new={'1' if created else '0'}"),
        status_code=302,
    )


class Google2FAIn(BaseModel):
    ticket: str = Field(min_length=10, max_length=2000)
    totp: str = Field(min_length=1, max_length=12)


@userAPI.post('/auth/google/2fa')
@limiter.limit("5/minute")
def google_2fa(request: Request, body: Google2FAIn, session: SessionDep):
    """Second step of a Google sign-in for an account with 2FA on."""
    uid = verify_2fa_ticket(body.ticket)
    user: User | None = get_user_by_id(uid, session) if uid else None
    if user is None or not user.twofa_confirmed:
        return JSONResponse(status_code=401, content={"code": "TICKET_INVALID", "statusText": "That sign-in expired. Please continue with Google again."})
    if not verify2FAcode(str(user.uid), body.totp.strip(), session):
        return JSONResponse(status_code=401, content={"code": "TOTP_INVALID", "statusText": "That code isn't right"})
    token: str = generate_token({"uid": str(user.uid), "email": user.email})
    return JSONResponse(status_code=200, content={"token": token, "uid": str(user.uid)})


@userAPI.get('/auth/2fa/{uid}')
@limiter.limit('3/minute')
def init2FA(request: Request, uid: str, session: SessionDep, current: CurrentUser):
    # 2FA enrolment must be authenticated AND restricted to the account owner.
    # Previously this was anonymous and keyed only on the path uid, so anyone
    # holding a uid could enrol — and the response handed back the raw TOTP
    # seed, which is enough to generate valid codes for that account forever.
    require_self(current, uid)

    user: User|None = get_user_by_id(uid, session)
    if user is None:
        return JSONResponse(status_code=404, content={"statusText": "User not found"})

    # Once 2FA is on, the secret is never shown again: a stolen session could
    # otherwise read it here and pass every later 2FA check.
    if user.twofa_confirmed:
        return JSONResponse(status_code=409, content={"code": "TWOFA_ON", "statusText": "Two-step verification is already on"})
    # A fresh secret each time, so a code scanned earlier by someone else is useless.
    user.twoFA_secret = seal_totp(random_base32())
    session.add(user)
    session.commit()
    session.refresh(user)

    twoFA_qr_uri = get_2FA_uri(user)
    stats, qr_code = get_qrcode(data=twoFA_qr_uri)

    # The QR image carries the secret for the authenticator app to read. The
    # same key is sent as text, in groups of four, for anyone who can't scan:
    # it is exactly what the QR encodes, and only while 2FA is being set up
    # (once it's on, this answers 409 above and never shows either again).
    key = reveal(user.twoFA_secret) or ""
    setup_key = " ".join(key[i:i + 4] for i in range(0, len(key), 4))
    return JSONResponse(status_code=stats, content={"data": qr_code, "setup_key": setup_key})


@userAPI.post('/auth/2fa/{uid}')
@limiter.limit('5/minute')
async def verify2FA(request: Request, uid: str, session: SessionDep, current: CurrentUser):
    require_self(current, uid)

    req_data = await request.json()
    code = str(req_data.get("code") or "").replace(" ", "")

    if verify2FAcode(uid, code, session):
        # The authenticator works: from now on a password sign-in needs a code (F8).
        user = get_user_by_id(uid, session)
        if user is not None and not user.twofa_confirmed:
            user.twofa_confirmed = True
            session.add(user)
            session.commit()
        return JSONResponse(status_code=200, content={
            "statusText": "2FA verified",
            "redirect": "/dashboard"
        })
    else:
        return JSONResponse(status_code=401, content={"statusText": "Invalid 2FA code"})


@userAPI.post('/auth/send-otp')
@limiter.limit("5/minute")
def send_otp(request: Request, email: EmailStr, session: SessionDep):
    user: User|None = get_user(email, session)
    if user is None:
        return JSONResponse(status_code=200, content=OTP_SENT)

    # Throttle repeat requests — code_expires_at is issued_at + OTP_TTL. A
    # throttled request answers like any other (no email is sent).
    if user.code_expires_at is not None:
        last_sent_at = user.code_expires_at - OTP_TTL
        if datetime.now() < last_sent_at + OTP_RESEND_COOLDOWN:
            return JSONResponse(status_code=200, content=OTP_SENT)

    otp = f"{randbelow(1_000_000):06d}"   # CSPRNG (security review F17)

    user.verification_code = otp
    user.code_expires_at = datetime.now() + OTP_TTL
    user.otp_attempts = 0

    session.add(user)
    session.commit()

    try:
        send_email(
            email,
            "Your OTP Code",
            f"Your OTP is {otp}. It expires in 10 minutes."
        )
    except Exception as E:
        print(f"[send-otp] email delivery failed: {type(E).__name__}")
        raise HTTPException(status_code=502, detail="We couldn't send the email right now. Try again in a minute.")

    return JSONResponse(status_code=200, content=OTP_SENT)


@userAPI.post('/auth/verify-otp')
@limiter.limit("5/minute")
def verify_otp(request: Request, email: EmailStr, code: str, session: SessionDep):
    user: User|None = get_user(email, session)
    if user is None or not user.verification_code or not user.code_expires_at:
        raise HTTPException(status_code=400, detail=BAD_OTP)

    if not code.isdigit() or len(code) != 6:
        raise HTTPException(status_code=400, detail="Invalid OTP format")

    if not hmac.compare_digest(user.verification_code, code):
        # A code is good for OTP_MAX_ATTEMPTS guesses in total, whatever IP
        # they come from — then it's burned and a new one must be requested.
        user.otp_attempts = (user.otp_attempts or 0) + 1
        if user.otp_attempts >= OTP_MAX_ATTEMPTS:
            user.verification_code = None
            user.code_expires_at = None
        session.add(user)
        session.commit()
        raise HTTPException(status_code=400, detail=BAD_OTP)

    if datetime.now() > user.code_expires_at:
        raise HTTPException(status_code=400, detail=BAD_OTP)

    user.verification_code = None
    user.code_expires_at = None
    user.email_verified = True

    session.add(user)
    events.email_verified(session, user.uid)
    session.commit()

    return JSONResponse(status_code=200, content={"message": "OTP verified successfully"})


# ── Forgot / change password (app/core/password_reset.py) ────────────
#   POST /auth/password/forgot  {email}               → always the same answer
#   POST /auth/password/verify  {email, code}         → {reset_token}
#   POST /auth/password/reset   {reset_token, password}
#   POST /auth/password/change  {current_password, new_password}   (signed in)
class ForgotIn(BaseModel):
    email: EmailStr


class VerifyCodeIn(BaseModel):
    email: EmailStr
    code: str = Field(min_length=1, max_length=12)


class ResetIn(BaseModel):
    reset_token: str = Field(min_length=10, max_length=200)
    password: str = Field(min_length=1, max_length=128)


class ChangeIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=1, max_length=128)


def _pw_error(e: password_reset.PasswordError) -> JSONResponse:
    return JSONResponse(status_code=e.status, content={"code": e.code, "message": e.message})


@userAPI.post('/auth/password/forgot')
@limiter.limit("5/minute")
def password_forgot(request: Request, body: ForgotIn, session: SessionDep):
    try:
        return password_reset.request(session, body.email, lambda to, subject, text: send_email(to, subject, text))
    except password_reset.PasswordError as e:
        return _pw_error(e)


@userAPI.post('/auth/password/verify')
@limiter.limit("10/minute")
def password_verify(request: Request, body: VerifyCodeIn, session: SessionDep):
    try:
        return password_reset.verify(session, body.email, body.code)
    except password_reset.PasswordError as e:
        return _pw_error(e)


@userAPI.post('/auth/password/reset')
@limiter.limit("10/minute")
def password_reset_set(request: Request, body: ResetIn, session: SessionDep):
    try:
        return password_reset.reset(session, body.reset_token, body.password)
    except password_reset.PasswordError as e:
        return _pw_error(e)


@userAPI.post('/auth/password/change')
@limiter.limit("5/minute")
def password_change(request: Request, body: ChangeIn, session: SessionDep, current: CurrentUser):
    uid = str(current.get("uid") if isinstance(current, dict) else getattr(current, "uid", ""))
    try:
        return password_reset.change(session, uid, body.current_password, body.new_password)
    except password_reset.PasswordError as e:
        return _pw_error(e)
