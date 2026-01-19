from pydantic import BaseModel, EmailStr


class userLogin(BaseModel):
    email: EmailStr
    password: str
    remember_me: bool


class userSignUp(BaseModel):
    fullname: str
    email: EmailStr
    password: str