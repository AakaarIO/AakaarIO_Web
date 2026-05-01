from pydantic import BaseModel, EmailStr
from typing import Optional

class userLogin(BaseModel):
    email: EmailStr
    password: str
    remember_me: Optional[bool] = False


class userSignUp(BaseModel):
    fullname: str
    email: EmailStr
    password: str


class newPswd(BaseModel):
    email: EmailStr
    new_password: str
    verification_code: str


class OTPSendRequest(BaseModel):
    email: EmailStr


class OTPVerifyRequest(BaseModel):
    email: EmailStr
    code: str