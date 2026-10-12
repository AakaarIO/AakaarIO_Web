from typing import Literal, Optional

from pydantic import BaseModel, EmailStr, Field, field_validator

PASSWORD_MIN = 8
PASSWORD_MAX = 128


def _password_policy(value: str) -> str:
    if len(value) < PASSWORD_MIN:
        raise ValueError(f"Password must be at least {PASSWORD_MIN} characters")
    if len(value) > PASSWORD_MAX:
        raise ValueError(f"Password must be at most {PASSWORD_MAX} characters")
    if value.strip() != value or not value.strip():
        raise ValueError("Password must not start or end with whitespace")
    if not (any(c.isalpha() for c in value) and any(c.isdigit() for c in value)):
        raise ValueError("Password must contain at least one letter and one number")
    return value


class userLogin(BaseModel):
    email: EmailStr
    password: str = Field(max_length=PASSWORD_MAX)
    # The UI never sent this field and it was required, so every login was a
    # 422. Optional now; it only extends the token lifetime.
    remember_me: bool = False
    # Required only when the account has 2FA switched on.
    totp_code: Optional[str] = Field(default=None, max_length=8)


class userSignUp(BaseModel):
    fullname: str = Field(min_length=1, max_length=128)
    email: EmailStr
    password: str

    @field_validator("password")
    @classmethod
    def _check_password(cls, value: str) -> str:
        return _password_policy(value)

    @field_validator("fullname")
    @classmethod
    def _strip_name(cls, value: str) -> str:
        value = " ".join(value.split())
        if not value:
            raise ValueError("Name is required")
        return value


OtpPurpose = Literal["verify_email", "reset_password"]


class OtpRequest(BaseModel):
    email: EmailStr
    purpose: OtpPurpose = "verify_email"


class OtpVerify(BaseModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")


class PasswordReset(BaseModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    new_password: str

    @field_validator("new_password")
    @classmethod
    def _check_password(cls, value: str) -> str:
        return _password_policy(value)


class PasswordChange(BaseModel):
    current_password: str = Field(max_length=PASSWORD_MAX)
    new_password: str

    @field_validator("new_password")
    @classmethod
    def _check_password(cls, value: str) -> str:
        return _password_policy(value)


class TotpCode(BaseModel):
    code: str = Field(min_length=6, max_length=8, pattern=r"^\d{6,8}$")


# Back-compat name for older imports.
class newPswd(PasswordReset):
    pass
