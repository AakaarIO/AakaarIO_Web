from datetime import datetime, timedelta
from sqlmodel import Field, SQLModel
from uuid import UUID


class User(SQLModel, table=True):
    uid: UUID = Field(unique=True)
    fullname: str = Field(max_length=128)
    email: str = Field(primary_key=True)
    password: str = Field(min_length=8, max_length=128)

    credits: int = Field(default=250) # 250 credits (trial period)

    verification_code: str|None = Field(default=None, max_length=6, nullable=True)
    code_expires_at: datetime|None = Field(default=None, nullable=True)

    twoFA_secret: str|None = Field(default=None, max_length=255, nullable=True)  # sealed: app/core/totp_secret.py
    # Legacy flag, never read: sign-in asks for a code when twofa_confirmed is set.
    is_2FA_enabled: bool = Field(default=False)

    # True once the person proved they read this inbox (an emailed code, a
    # password reset, or Google). Sign-up alone never sets it.
    email_verified: bool = Field(default=False, sa_column_kwargs={"server_default": "0"})
    otp_attempts: int = Field(default=0, sa_column_kwargs={"server_default": "0"})  # wrong guesses at the current emailed code
    # Security review F8. Bumped to revoke every sign-in token issued so far
    # (app/core/jwt_utilities.py); and True once the person proved their
    # authenticator app works, after which signing in with a password needs a code.
    token_version: int = Field(default=0, sa_column_kwargs={"server_default": "0"})
    twofa_confirmed: bool = Field(default=False, sa_column_kwargs={"server_default": "0"})


class Token(SQLModel, table=True):
    uid: UUID = Field(primary_key=True)
    owner: UUID = Field(foreign_key="user.uid")  # same type as user.uid: Postgres refuses a mismatched foreign key
    access_token: str = Field(max_length=512)
    created_at: datetime = Field(default_factory=datetime.now)
    expires_at: datetime = Field(default_factory=lambda: datetime.now() + timedelta(days=30))


class Prompts(SQLModel, table=True):
    id: int = Field(primary_key=True)
    owner: UUID = Field(foreign_key="user.uid")  # same type as user.uid: Postgres refuses a mismatched foreign key
    prompt: str = Field(max_length=512)


# Design storage in folder format


class PasswordReset(SQLModel, table=True):
    """One "forgot password" request (app/core/password_reset.py).

    Only keyed hashes are stored — never the emailed code or the reset token.
    A request is single-use, expires, and locks after too many wrong codes.
    """
    __tablename__ = "password_resets"

    id: int | None = Field(default=None, primary_key=True)
    email: str = Field(index=True, max_length=320)
    code_hash: str = Field(max_length=64)
    token_hash: str | None = Field(default=None, max_length=64, index=True)
    attempts: int = Field(default=0)
    created_at: datetime = Field(default_factory=datetime.now)
    expires_at: datetime
    verified_at: datetime | None = None
    token_expires_at: datetime | None = None
    used_at: datetime | None = None
    cancelled: bool = Field(default=False)
