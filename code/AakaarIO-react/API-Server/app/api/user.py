from fastapi import Request, Form
from fastapi.responses import JSONResponse

from app.core.jwt_utilities import generate_token
from app.core.config import limiter
from app.core.auth import (
    get_2FA_uri, get_qrcode,
    verify2FAcode
)

from app.forms.user import (
    userLogin, userSignUp,
    OTPSendRequest, OTPVerifyRequest,
)

from app.models.user import User
from app.models import (
    SessionDep, register_user,
    get_user_by_id, get_user,
)

from app.core.email import generate_otp, get_otp_expiry, send_otp_email

from . import userAPI

from uuid import uuid4
from typing import Annotated
from pyotp import random_base32
from passlib.hash import pbkdf2_sha256 as secure_password
from datetime import datetime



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


@userAPI.post('/auth/send-otp')
@limiter.limit("3/minute")
def send_otp(request: Request, data: Annotated[OTPSendRequest, Form()], session: SessionDep):
    """Generate and send OTP to user's email for password reset/verification."""
    user: User|None = get_user(data.email, session)
    if user is None:
        return JSONResponse(status_code=404, content={"statusText": "User not found"})

    # Generate 6-digit OTP
    otp_code = generate_otp()
    expiry = get_otp_expiry(minutes=10)

    # Save OTP and expiry to user record
    user.verification_code = otp_code
    user.code_expires_at = expiry
    session.add(user)
    session.commit()

    # Send OTP email
    success, message = send_otp_email(user.email, otp_code)
    if not success:
        return JSONResponse(status_code=500, content={"statusText": f"Failed to send email: {message}"})

    return JSONResponse(status_code=200, content={
        "statusText": "OTP sent successfully",
        "message": "Check your email for the verification code"
    })


@userAPI.post('/auth/verify-otp')
@limiter.limit("5/minute")
def verify_otp(request: Request, data: Annotated[OTPVerifyRequest, Form()], session: SessionDep):
    """Verify OTP code for password reset/verification."""
    user: User|None = get_user(data.email, session)
    if user is None:
        return JSONResponse(status_code=404, content={"statusText": "User not found"})

    # Check if OTP matches and is not expired
    if user.verification_code != data.code:
        return JSONResponse(status_code=400, content={"statusText": "Invalid verification code"})

    if user.code_expires_at is None or datetime.now() > user.code_expires_at:
        return JSONResponse(status_code=400, content={"statusText": "Verification code has expired"})

    # OTP is valid - clear it from database (optional security measure)
    # user.verification_code = None
    # user.code_expires_at = None
    # session.add(user)
    # session.commit()

    return JSONResponse(status_code=200, content={
        "statusText": "OTP verified successfully",
        "verified": True,
        "message": "You can now reset your password"
    })
