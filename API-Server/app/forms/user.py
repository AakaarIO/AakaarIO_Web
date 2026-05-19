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


class changePassword(BaseModel):
    email: EmailStr
    old_password: str
    new_password: str

class resetPassword(BaseModel):
    email: EmailStr
    new_password: str
    otp_code: str

class sendOTP(BaseModel):
    email: EmailStr

class updateProfile(BaseModel):
    fullname: str

class submitFeedback(BaseModel):
    message: str
    rating: int