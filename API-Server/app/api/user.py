from fastapi import Request, Form, HTTPException
from fastapi.responses import JSONResponse, RedirectResponse

from app.core.jwt_utilities import revoke_sessions, session_token
from app.core.config import limiter
from app.core.deps import CurrentUser, require_self
from app.core.email import send_email
from app.core import google_oauth
from app.core import password_reset
from app.services import events
from pydantic import BaseModel, Field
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
    get_user_by_id, get_user,
)

from . import userAPI

from uuid import uuid4
from typing import Annotated
from datetime import datetime, timedelta
from hmac import compare_digest
from secrets import randbelow, token_urlsafe
from pydantic import EmailStr
from pyotp import random_base32
from passlib.hash import pbkdf2_sha256 as secure_password


OTP_TTL = timedelta(minutes=10)
OTP_RESEND_COOLDOWN = timedelta(minutes=1)
# Checked against when the email is unknown, so a miss takes as long as a
# wrong password and the timing doesn't reveal which accounts exist.
_NO_SUCH_USER = secure_password.hash(token_urlsafe(16))


def _signed_in(user: User) -> JSONResponse:
    return JSONResponse(status_code=200, content={"token": session_token(user), "uid": str(user.uid)})


@userAPI.post('/auth/signup')
@limiter.limit("5/minute")
def signup(request: Request, data: Annotated[userSignUp, Form()], session: SessionDep):
    try:
        password_reset.check_policy(data.password)  # the same rule as reset and change
    except password_reset.PasswordError as e:
        return _pw_error(e)
    user: User = User(
        uid=uuid4(),
        fullname=data.fullname,
        email=data.email,
        twoFA_secret=random_base32(),
        password=secure_password.hash(data.password),
    )
    events.user_registered(session, user.uid, email=user.email, fullname=user.fullname)  # commits with the user
    stats, msg = register_user(user, session)
    if stats==200:
        return _signed_in(user)

    return JSONResponse(status_code=stats, content={"message": msg})


@userAPI.post('/auth/login')
@limiter.limit("5/minute")
def login(request: Request, data: Annotated[userLogin, Form()], session: SessionDep):
    # One answer for an unknown email and a wrong password, so sign-in can't
    # be used to find out who has an account.
    user: User|None = get_user(data.email, session)
    if not secure_password.verify(data.password, user.password if user else _NO_SUCH_USER) or user is None:
        return JSONResponse(status_code=401, content={"code": "invalid_credentials", "statusText": "Invalid email or password"})

    if user.is_2FA_enabled:
        if not data.code:
            return JSONResponse(status_code=401, content={"code": "2fa_required", "statusText": "Enter the code from your authenticator app"})
        if not verify2FAcode(str(user.uid), data.code, session):
            return JSONResponse(status_code=401, content={"code": "2fa_invalid", "statusText": "That code isn't right"})

    events.user_active(session, user.uid)
    session.commit()
    return _signed_in(user)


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
            twoFA_secret=random_base32(),
            password=secure_password.hash(token_urlsafe(32)),
        )
        events.user_registered(session, user.uid, email=user.email, fullname=user.fullname, via="google")
        stats, _msg = register_user(user, session)
        if stats != 200:
            return back('google_account')
        created = True
    elif user.is_2FA_enabled:
        # Google proves the email, not the second factor: these accounts sign
        # in with their password and authenticator code.
        return back('google_2fa')

    token: str = session_token(user)
    return RedirectResponse(
        google_oauth.frontend(f"/auth/callback#token={token}&uid={user.uid}&new={'1' if created else '0'}"),
        status_code=302,
    )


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
    if user.is_2FA_enabled:
        return JSONResponse(status_code=409, content={"statusText": "2FA is already on"})

    # A fresh secret for each enrolment: one shown earlier and never confirmed
    # can't be used later.
    user.twoFA_secret = random_base32()
    session.add(user)
    session.commit()
    twoFA_qr_uri = get_2FA_uri(user)
    stats, qr_code = get_qrcode(data=twoFA_qr_uri)

    # The QR image carries the secret for the authenticator app to read. The
    # raw seed is deliberately NOT echoed in the JSON body.
    return JSONResponse(status_code=stats, content={"data": qr_code})


@userAPI.post('/auth/2fa/{uid}')
@limiter.limit('5/minute')
async def verify2FA(request: Request, uid: str, session: SessionDep, current: CurrentUser):
    require_self(current, uid)

    req_data = await request.json()
    code = req_data.get("code")

    if not verify2FAcode(uid, code, session):
        return JSONResponse(status_code=401, content={"statusText": "Invalid 2FA code"})

    # The first good code confirms the authenticator works: from now on sign-in asks for one.
    user = get_user_by_id(uid, session)
    if user is not None and not user.is_2FA_enabled:
        user.is_2FA_enabled = True
        session.add(user)
        session.commit()
    return JSONResponse(status_code=200, content={"statusText": "2FA verified", "enabled": True})


@userAPI.delete('/auth/2fa/{uid}')
@limiter.limit('5/minute')
async def disable2FA(request: Request, uid: str, session: SessionDep, current: CurrentUser):
    require_self(current, uid)
    code = (await request.json()).get("code")
    user = get_user_by_id(uid, session)
    if user is None or not user.is_2FA_enabled:
        return JSONResponse(status_code=409, content={"statusText": "2FA is not on"})
    if not verify2FAcode(uid, code, session):
        return JSONResponse(status_code=401, content={"statusText": "Invalid 2FA code"})
    user.is_2FA_enabled = False
    session.add(user)
    session.commit()
    return JSONResponse(status_code=200, content={"statusText": "2FA turned off", "enabled": False})


@userAPI.post('/auth/logout-all')
@limiter.limit('5/minute')
def logout_everywhere(request: Request, session: SessionDep, current: CurrentUser):
    """Sign this account out of every device, this one included."""
    user = get_user_by_id(str(current["uid"]), session)
    if user is None:
        raise HTTPException(status_code=401, detail="Unauthorized")
    revoke_sessions(session, user)
    session.commit()
    return JSONResponse(status_code=200, content={"message": "Signed out everywhere"})


@userAPI.post('/auth/send-otp')
@limiter.limit("5/minute")
def send_otp(request: Request, email: EmailStr, session: SessionDep):
    user: User|None = get_user(email, session)
    if user is None:  # same answer as for a real account: no probing who has one
        return JSONResponse(status_code=200, content={"message": "OTP sent successfully"})

    # Throttle repeat requests — code_expires_at is issued_at + OTP_TTL
    if user.code_expires_at is not None:
        last_sent_at = user.code_expires_at - OTP_TTL
        if datetime.now() < last_sent_at + OTP_RESEND_COOLDOWN:
            raise HTTPException(
                status_code=429,
                detail="Please wait before requesting another OTP"
            )

    otp = f"{randbelow(1_000_000):06d}"

    user.verification_code = otp
    user.code_expires_at = datetime.now() + OTP_TTL

    session.add(user)
    session.commit()

    try:
        send_email(
            email,
            "Your OTP Code",
            f"Your OTP is {otp}. It expires in 10 minutes."
        )
    except Exception as E:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to send OTP email: {E}"
        )

    return JSONResponse(status_code=200, content={"message": "OTP sent successfully"})


@userAPI.post('/auth/verify-otp')
@limiter.limit("5/minute")
def verify_otp(request: Request, email: EmailStr, code: str, session: SessionDep):
    if not code.isdigit() or len(code) != 6:
        raise HTTPException(status_code=400, detail="Invalid OTP format")

    user: User|None = get_user(email, session)
    if user is None or not user.verification_code or not user.code_expires_at:
        raise HTTPException(status_code=400, detail="Invalid OTP")

    if not compare_digest(user.verification_code, code):
        raise HTTPException(status_code=400, detail="Invalid OTP")

    if datetime.now() > user.code_expires_at:
        raise HTTPException(status_code=400, detail="OTP expired")

    user.verification_code = None
    user.code_expires_at = None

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
