from pydantic import BaseModel, EmailStr


class userLogin(BaseModel):
    email: EmailStr
    password: str
    # The sign-in page doesn't send this; requiring it rejected every email sign-in with a 422.
    remember_me: bool = False
    # The authenticator code, for accounts with 2FA on (asked for after a 401 "2fa_required").
    code: str | None = None


class userSignUp(BaseModel):
    fullname: str
    email: EmailStr
    password: str


class newPswd(BaseModel):
    email: EmailStr
    new_password: str
    verification_code: str