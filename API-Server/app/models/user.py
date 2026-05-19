from datetime import datetime, timedelta
from sqlmodel import Field, SQLModel
from uuid import UUID


class User(SQLModel, table=True):
    uid: UUID = Field(unique=True)
    fullname: str = Field(max_length=128)
    email: str = Field(primary_key=True)
    password: str = Field(min_length=8, max_length=128)

    credits: int = Field(default=250) # 250 credits (trial period)

    verification_code: str|None = Field(default='000000', max_length=6, nullable=True)
    code_expires_at: datetime|None = Field(default_factory=datetime.utcnow, nullable=True)

    twoFA_secret: str|None = Field(default='000000', max_length=32, nullable=True)
    is_2FA_enabled: bool = Field(default=True)


class Token(SQLModel, table=True):
    uid: UUID = Field(primary_key=True, unique=True)
    owner: str = Field(foreign_key="user.uid")
    access_token: str = Field(max_length=512)
    created_at: datetime = Field(default_factory=datetime.utcnow)
    expires_at: datetime = Field(default_factory=lambda: datetime.utcnow() + timedelta(days=30))


class Prompts(SQLModel, table=True):
    id: int = Field(primary_key=True)
    owner: str = Field(foreign_key="user.uid")
    prompt: str = Field(max_length=512)


# Design storage in folder format
