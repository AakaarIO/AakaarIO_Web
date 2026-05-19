from fastapi import Request, Form
from fastapi.responses import JSONResponse

from app.core.jwt_utilities import generate_token, verify_token
from app.core.config import limiter
from app.core.auth import (
    get_2FA_uri, get_qrcode,
    verify2FAcode
)

from app.forms.user import (
    userLogin, userSignUp,
    changePassword, resetPassword,
    sendOTP, updateProfile, submitFeedback
)

from app.core.jwt_utilities import generate_token, verify_token
from datetime import datetime, timedelta
import random

from app.models.user import User
from app.models import (
    SessionDep, register_user,
    get_user_by_id, get_user,
)

from . import userAPI

from uuid import uuid4
from typing import Annotated
from pyotp import random_base32
from passlib.hash import pbkdf2_sha256 as secure_password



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


@userAPI.get('/auth/2fa/{uid}')
@limiter.limit('3/minute')
def init2FA(request: Request, uid: str, session: SessionDep):
    # Auth check
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        return JSONResponse(status_code=401, content={"message": "Unauthorized"})
    token = auth_header.split(" ")[1]
    if not verify_token(token):
        return JSONResponse(status_code=401, content={"message": "Invalid token"})

    user: User|None = get_user_by_id(uid, session)
    if user is None:
        return JSONResponse(status_code=404, content={"statusText": "User not found"})
    
    twoFA_qr_uri = get_2FA_uri(user)
    stats, qr_code = get_qrcode(data=twoFA_qr_uri)

    return JSONResponse(status_code=stats, content={
        "data": qr_code, "twoFA_secret": user.twoFA_secret
    })

@userAPI.post('/auth/2fa/{uid}')
async def verify2FA(req: Request, uid: str, session: SessionDep):
    req_data = await req.json()
    code = req_data.get("code")

    if verify2FAcode(uid, code, session):
        return JSONResponse(status_code=200, content={
            "statusText": "2FA verified",
            "redirect": "/dashboard"
        })
    else:
        return JSONResponse(status_code=401, content={"statusText": "Invalid 2FA code"})


# ── Change Password ───────────────────────────────────────────────
@userAPI.post('/auth/change-password')
@limiter.limit("3/minute")
def change_password(request: Request, data: Annotated[changePassword, Form()], session: SessionDep):
    user: User|None = get_user(data.email, session)
    if user is None:
        return JSONResponse(status_code=404, content={"message": "User not found"})

    if not secure_password.verify(data.old_password, user.password):
        return JSONResponse(status_code=401, content={"message": "Old password is incorrect"})

    user.password = secure_password.hash(data.new_password)
    session.add(user)
    session.commit()
    return JSONResponse(status_code=200, content={"message": "Password changed successfully"})


# ── Send OTP ──────────────────────────────────────────────────────
@userAPI.post('/auth/send-otp')
@limiter.limit("3/minute")
def send_otp(request: Request, data: Annotated[sendOTP, Form()], session: SessionDep):
    user: User|None = get_user(data.email, session)
    if user is None:
        return JSONResponse(status_code=404, content={"message": "User not found"})

    otp = str(random.randint(100000, 999999))
    user.verification_code = otp
    user.code_expires_at = datetime.utcnow() + timedelta(minutes=10)
    session.add(user)
    session.commit()

    # TODO: Send email — Sham's task
    # send_email(user.email, otp)

    return JSONResponse(status_code=200, content={"message": "OTP sent to registered email"})


# ── Verify OTP ────────────────────────────────────────────────────
@userAPI.post('/auth/verify-otp')
@limiter.limit("5/minute")
def verify_otp(request: Request, data: Annotated[dict, Form()], session: SessionDep):
    email = data.get("email")
    code = data.get("code")

    user: User|None = get_user(email, session)
    if user is None:
        return JSONResponse(status_code=404, content={"message": "User not found"})

    if user.verification_code != code:
        return JSONResponse(status_code=400, content={"message": "Invalid OTP"})

    if datetime.utcnow() > user.code_expires_at:
        return JSONResponse(status_code=400, content={"message": "OTP expired. Please request a new one"})

    # Clear OTP after successful verify
    user.verification_code = None
    user.code_expires_at = None
    session.add(user)
    session.commit()

    return JSONResponse(status_code=200, content={"message": "OTP verified successfully"})


# ── Reset Password ────────────────────────────────────────────────
@userAPI.post('/auth/reset-password')
@limiter.limit("3/minute")
def reset_password(request: Request, data: Annotated[resetPassword, Form()], session: SessionDep):
    user: User|None = get_user(data.email, session)
    if user is None:
        return JSONResponse(status_code=404, content={"message": "User not found"})

    if user.verification_code != data.otp_code:
        return JSONResponse(status_code=400, content={"message": "Invalid OTP"})

    if datetime.utcnow() > user.code_expires_at:
        return JSONResponse(status_code=400, content={"message": "OTP expired. Please request a new one"})

    user.password = secure_password.hash(data.new_password)
    user.verification_code = None
    user.code_expires_at = None
    session.add(user)
    session.commit()

    return JSONResponse(status_code=200, content={"message": "Password reset successfully"})


# ── Get User Profile ──────────────────────────────────────────────
@userAPI.get('/user/profile')
@limiter.limit("10/minute")
def get_profile(request: Request, session: SessionDep):
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        return JSONResponse(status_code=401, content={"message": "Unauthorized"})

    payload = verify_token(auth_header.split(" ")[1])
    if not payload:
        return JSONResponse(status_code=401, content={"message": "Invalid token"})

    user: User|None = get_user_by_id(payload["uid"], session)
    if user is None:
        return JSONResponse(status_code=404, content={"message": "User not found"})

    return JSONResponse(status_code=200, content={
        "uid": str(user.uid),
        "fullname": user.fullname,
        "email": user.email,
        "credits": user.credits,
        "is_2FA_enabled": user.is_2FA_enabled,
    })


# ── Update User Profile ───────────────────────────────────────────
@userAPI.put('/user/profile')
@limiter.limit("5/minute")
def update_profile(request: Request, data: Annotated[updateProfile, Form()], session: SessionDep):
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        return JSONResponse(status_code=401, content={"message": "Unauthorized"})

    payload = verify_token(auth_header.split(" ")[1])
    if not payload:
        return JSONResponse(status_code=401, content={"message": "Invalid token"})

    user: User|None = get_user_by_id(payload["uid"], session)
    if user is None:
        return JSONResponse(status_code=404, content={"message": "User not found"})

    user.fullname = data.fullname
    session.add(user)
    session.commit()

    return JSONResponse(status_code=200, content={"message": "Profile updated successfully"})


# ── Get Credits Balance ───────────────────────────────────────────
@userAPI.get('/user/credits')
@limiter.limit("10/minute")
def get_credits(request: Request, session: SessionDep):
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        return JSONResponse(status_code=401, content={"message": "Unauthorized"})

    payload = verify_token(auth_header.split(" ")[1])
    if not payload:
        return JSONResponse(status_code=401, content={"message": "Invalid token"})

    user: User|None = get_user_by_id(payload["uid"], session)
    if user is None:
        return JSONResponse(status_code=404, content={"message": "User not found"})

    return JSONResponse(status_code=200, content={
        "credits": user.credits,
        "uid": str(user.uid),
    })