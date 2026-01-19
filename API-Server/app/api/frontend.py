from fastapi import Request, Form
from fastapi.responses import JSONResponse

from app.core.jwt_utilities import generate_token
from app.core.config import limiter

from app.forms.frontend import userLogin, userSignUp

from app.models.user import User
from app.models import (
    SessionDep, register_user,
    get_user,
)

from . import frontAPI

from uuid import uuid4
from typing import Annotated
from passlib.hash import pbkdf2_sha256 as secure_password



@frontAPI.post('/auth/signup')
@limiter.limit("5/minute")
def signup(request: Request, data: Annotated[userSignUp, Form()], session: SessionDep):
    user: User = User(
        uid=uuid4(),
        fullname=data.fullname,
        email=data.email,
        password=secure_password.hash(data.password),
    )
    stats, msg = register_user(user, session)
    if stats==200:
        token: str = generate_token({"uid": str(user.uid), "email": user.email})
        return JSONResponse(status_code=stats, content={"token": token})

    return JSONResponse(status_code=stats, content={"message": msg})


@frontAPI.post('/auth/login')
@limiter.limit("5/minute")
def login(request: Request, data: Annotated[userLogin, Form()], session: SessionDep):
    user: User|None = get_user(data.email, session)
    if user is None:
        return JSONResponse(status_code=404, content={"statusText": "User not found"})
    if not secure_password.verify(data.password, user.password):
        return JSONResponse(status_code=401, content={"statusText": "Invalid password"})
    token: str = generate_token({"uid": str(user.uid), "email": user.email})
    return JSONResponse(status_code=200, content={"token": token})
