from pydantic import BaseModel, EmailStr


class userLogin(BaseModel):
    email: EmailStr
    password: str
    # The sign-in page doesn't send this; requiring it rejected every email sign-in with a 422.
    remember_me: bool = False


class userSignUp(BaseModel):
    fullname: str
    email: EmailStr
    password: str


class newPswd(BaseModel):
    email: EmailStr
    new_password: str
    verification_code: str