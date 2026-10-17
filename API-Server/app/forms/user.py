from pydantic import BaseModel, EmailStr


class userLogin(BaseModel):
    email: EmailStr
    password: str
    # The login form never sends this field; it was required, so every sign-in was a 422.
    remember_me: bool = False


class userSignUp(BaseModel):
    fullname: str
    email: EmailStr
    password: str


class newPswd(BaseModel):
    email: EmailStr
    new_password: str
    verification_code: str