from datetime import datetime, timedelta, timezone
from sqlmodel import Field, SQLModel
from uuid import UUID


class User(SQLModel, table=True):
    uid: UUID = Field(unique=True)
    fullname: str = Field(max_length=128)
    email: str = Field(primary_key=True)
    password: str = Field(min_length=8, max_length=128)

    credits: int = Field(default=250) # 250 credits (trial period)

    # Timezone-aware datetimes only: Postgres TIMESTAMPTZ rejects naive values.
    verification_code: str|None = Field(default=None, max_length=6, nullable=True)
    code_expires_at: datetime|None = Field(default=None, nullable=True)

    twoFA_secret: str|None = Field(default=None, max_length=32, nullable=True)
    # Off until the user turns it on in Settings (on, a sign-in would need an authenticator code).
    is_2FA_enabled: bool = Field(default=False)


class Token(SQLModel, table=True):
    uid: UUID = Field(primary_key=True, unique=True)
    owner: UUID = Field(foreign_key="user.uid")  # same type as user.uid (Postgres needs the match)
    access_token: str = Field(max_length=512)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    expires_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc) + timedelta(days=30))


class Prompts(SQLModel, table=True):
    id: int = Field(primary_key=True)
    owner: UUID = Field(foreign_key="user.uid")
    prompt: str = Field(max_length=512)


# Design storage in folder format
