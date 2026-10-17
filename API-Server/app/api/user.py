from fastapi import Request, Form, HTTPException
from fastapi.responses import JSONResponse, RedirectResponse

from app.core.jwt_utilities import generate_token
from app.core.config import limiter
from app.core.deps import CurrentUser, require_self
from app.core.email import send_email
from app.core import google_oauth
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
from datetime import datetime, timedelta, timezone
from random import randint
from secrets import token_urlsafe
from pydantic import EmailStr
from pyotp import random_base32
from passlib.hash import pbkdf2_sha256 as secure_password


OTP_TTL = timedelta(minutes=10)


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(dt: datetime) -> datetime:
    """SQLite hands back naive datetimes; Postgres aware ones. Treat naive as UTC."""
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
OTP_RESEND_COOLDOWN = timedelta(minutes=1)


@userAPI.post('/auth/signup')
@limiter.limit("5/minute")
def signup(request: Request, data: Annotated[userSignUp, Form()], session: SessionDep):
    user: User = User(
        uid=uuid4(),
        fullname=data.fullname,
        email=data.email,
        twoFA_secret=random_base32(),
        password=secure_password.hash(data.password),
    )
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
def login(request: Request, data: Annotated[userLogin, Form()], session: SessionDep):
    user: User|None = get_user(data.email, session)
    if user is None:
        return JSONResponse(status_code=404, content={"statusText": "User not found"})

    if not secure_password.verify(data.password, user.password):
        return JSONResponse(status_code=401, content={"statusText": "Invalid password"})

    token: str = generate_token(
        {
            "uid": str(user.uid), 
            "email": user.email,
        }
    )
    return JSONResponse(status_code=200, content={
        "token": token, "uid": str(user.uid)
    })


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
        stats, _msg = register_user(user, session)
        if stats != 200:
            return back('google_account')
        created = True

    token: str = generate_token({"uid": str(user.uid), "email": user.email})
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

    if verify2FAcode(uid, code, session):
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
        raise HTTPException(status_code=404, detail="User not found")

    # Throttle repeat requests — code_expires_at is issued_at + OTP_TTL
    if user.code_expires_at is not None:
        last_sent_at = _aware(user.code_expires_at) - OTP_TTL
        if _utc_now() < last_sent_at + OTP_RESEND_COOLDOWN:
            raise HTTPException(
                status_code=429,
                detail="Please wait before requesting another OTP"
            )

    otp = str(randint(100000, 999999))

    user.verification_code = otp
    user.code_expires_at = _utc_now() + OTP_TTL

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
    user: User|None = get_user(email, session)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")

    if not user.verification_code or not user.code_expires_at:
        raise HTTPException(status_code=400, detail="OTP not found")

    if not code.isdigit() or len(code) != 6:
        raise HTTPException(status_code=400, detail="Invalid OTP format")

    if user.verification_code != code:
        raise HTTPException(status_code=400, detail="Invalid OTP")

    if _utc_now() > _aware(user.code_expires_at):
        raise HTTPException(status_code=400, detail="OTP expired")

    user.verification_code = None
    user.code_expires_at = None

    session.add(user)
    session.commit()

    return JSONResponse(status_code=200, content={"message": "OTP verified successfully"})
