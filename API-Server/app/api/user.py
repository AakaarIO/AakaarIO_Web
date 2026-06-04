from fastapi import APIRouter, HTTPException, Request, Form, Depends
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session
from datetime import datetime, timedelta
from uuid import uuid4
from typing import Annotated
import random

from Database.database import get_db
from app.core.email import send_email
from pydantic import EmailStr
from app.core.jwt_utilities import generate_token
from app.core.config import limiter
from app.core.auth import get_2FA_uri, get_qrcode, verify2FAcode

from app.forms.user import userLogin, userSignUp
from app.models.user import User
from app.models import SessionDep, get_user_by_id

from pyotp import random_base32
from passlib.hash import pbkdf2_sha256 as secure_password


router = APIRouter(
    prefix="/auth",
    tags=["User-App API"]
)


# =========================
# SIGNUP
# =========================
@router.post("/signup")
@limiter.limit("5/minute")
def signup(
    request: Request,
    data: Annotated[userSignUp, Form()],
    db: Session = Depends(get_db)
):

    existing_user = db.query(User).filter(User.email == data.email).first()

    if existing_user:
        raise HTTPException(
            status_code=400,
            detail="User already exists"
        )

    if len(data.password) < 8:
        raise HTTPException(
            status_code=400,
            detail="Password must be at least 8 characters"
        )

    user = User(
        uid=uuid4(),
        fullname=data.fullname,
        email=data.email,
        twoFA_secret=random_base32(),
        password=secure_password.hash(data.password),
    )

    db.add(user)
    db.commit()
    db.refresh(user)

    print("USER SAVED:", user.email)

    token = generate_token({
        "uid": str(user.uid),
        "email": user.email
    })

    return JSONResponse(
        status_code=200,
        content={
            "token": token,
            "uid": str(user.uid),
            "message": "Signup successful"
        }
    )


# =========================
# LOGIN
# =========================
@router.post('/login')
@limiter.limit("5/minute")
def login(
    request: Request,
    data: Annotated[userLogin, Form()],
    db: Session = Depends(get_db)
):

    print("LOGIN EMAIL:", data.email)

    user = db.query(User).filter(User.email == data.email).first()

    print("FOUND USER:", user)

    if user is None:
        return JSONResponse(
            status_code=404,
            content={
                "statusText": "User not found"
            }
        )

    if not secure_password.verify(data.password, user.password):
        return JSONResponse(
            status_code=401,
            content={
                "statusText": "Invalid password"
            }
        )

    token = generate_token({
        "uid": str(user.uid),
        "email": user.email,
    })

    return JSONResponse(
        status_code=200,
        content={
            "token": token,
            "uid": str(user.uid),
            "message": "Login successful"
        }
    )


# =========================
# 2FA INIT
# =========================
@router.get("/2fa/{uid}")
@limiter.limit("3/minute")
def init2FA(
    request: Request,
    uid: str,
    session: SessionDep
):

    user = get_user_by_id(uid, session)

    if user is None:
        return JSONResponse(
            status_code=404,
            content={
                "statusText": "User not found"
            }
        )

    twoFA_qr_uri = get_2FA_uri(user)

    status, qr_code = get_qrcode(data=twoFA_qr_uri)

    return JSONResponse(
        status_code=status,
        content={
            "data": qr_code,
            "twoFA_secret": user.twoFA_secret
        }
    )


# =========================
# 2FA VERIFY
# =========================
@router.post("/2fa/{uid}")
async def verify2FA(
    req: Request,
    uid: str,
    session: SessionDep
):

    req_data = await req.json()

    code = req_data.get("code")

    if verify2FAcode(uid, code, session):

        return JSONResponse(
            status_code=200,
            content={
                "statusText": "2FA verified",
                "redirect": "/dashboard"
            }
        )

    return JSONResponse(
        status_code=401,
        content={
            "statusText": "Invalid 2FA code"
        }
    )


# =========================
# SEND OTP
# =========================
@router.post("/send-otp")
def send_otp(
    email: EmailStr,
    db: Session = Depends(get_db)
):

    print("EMAIL RECEIVED:", email)

    user = db.query(User).filter(User.email == email).first()

    print("USER FOUND:", user)

    if not user:
        raise HTTPException(
            status_code=404,
            detail="User not found"
        )

    # Prevent multiple requests
    if user.code_expires_at:

        last_sent_time = user.code_expires_at - timedelta(minutes=10)

        if datetime.utcnow() < last_sent_time + timedelta(minutes=1):

            raise HTTPException(
                status_code=429,
                detail="Please wait before requesting another OTP"
            )

    # Generate OTP
    otp = str(random.randint(100000, 999999))

    print("OTP GENERATED:", otp)

    # Save OTP
    user.verification_code = otp
    user.code_expires_at = datetime.utcnow() + timedelta(minutes=10)

    db.commit()

    try:

        # SEND EMAIL
        send_email(
            email,
            "Your OTP Code",
            f"Your OTP is {otp}. It expires in 10 minutes."
        )

        print("EMAIL SENT SUCCESSFULLY")

    except Exception as e:

        print("EMAIL ERROR:", str(e))

        raise HTTPException(
            status_code=500,
            detail=f"Failed to send OTP email: {str(e)}"
        )

    return {
        "message": "OTP sent successfully"
    }


# =========================
# VERIFY OTP
# =========================
@router.post("/verify-otp")
def verify_otp(
    email: EmailStr,
    code: str,
    db: Session = Depends(get_db)
):

    user = db.query(User).filter(User.email == email).first()

    if not user:
        raise HTTPException(
            status_code=404,
            detail="User not found"
        )

    if not user.verification_code or not user.code_expires_at:
        raise HTTPException(
            status_code=400,
            detail="OTP not found"
        )

    if not code.isdigit() or len(code) != 6:
        raise HTTPException(
            status_code=400,
            detail="Invalid OTP format"
        )

    if user.verification_code != code:
        raise HTTPException(
            status_code=400,
            detail="Invalid OTP"
        )

    if datetime.utcnow() > user.code_expires_at:
        raise HTTPException(
            status_code=400,
            detail="OTP expired"
        )

    user.verification_code = None
    user.code_expires_at = None

    db.commit()

    return {
        "message": "OTP verified successfully"
    }