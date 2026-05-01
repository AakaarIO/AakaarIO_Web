from pydantic import BaseModel, EmailStr


class userLogin(BaseModel):
    email: EmailStr
    password: str
    remember_me: bool


class userSignUp(BaseModel):
    fullname: str
    email: EmailStr
    password: str


class newPswd(BaseModel):
    email: EmailStr
    new_password: str
    verification_code: str

class ChangePassword(BaseModel):
    email: EmailStr
    old_password: str
    new_password: str