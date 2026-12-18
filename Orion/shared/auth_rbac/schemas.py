"""Pydantic v2 schemas for auth.

`hashed_password` appears in no schema here — it must never be serialised
(global_rule 6).
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from shared.auth_rbac.password import BCRYPT_MAX_BYTES


class LoginRequest(BaseModel):
    email: EmailStr
    # max_length is characters, not bytes, so this is a cheap upper bound —
    # `hash_password` enforces the real 72-byte limit.
    password: str = Field(min_length=8, max_length=BCRYPT_MAX_BYTES)


class RegisterRequest(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=1, max_length=200)
    password: str = Field(min_length=8, max_length=BCRYPT_MAX_BYTES)


class RefreshRequest(BaseModel):
    refresh_token: str = Field(min_length=1)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int


class TokenPairResponse(TokenResponse):
    """Login/refresh response. `expires_in` describes the access token."""

    refresh_token: str


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: EmailStr
    full_name: str
    is_active: bool
    created_at: datetime


class PrincipalRead(BaseModel):
    """`/auth/me` — who the caller is and what they may do."""

    user_id: uuid.UUID
    workspace_id: uuid.UUID
    email: EmailStr
    # Display name (from AakaarIO for SSO users); empty when unknown.
    full_name: str = ""
    permissions: list[str]
    # Access level: 5 Owner, 4 Admin, 3 Manager, 2 Team Lead, 1 Employee.
    level: int = 1
    level_name: str = "Employee"
    workspace_name: str = ""
    # Whether the Secure Vault exists for this person (it stays hidden otherwise).
    vault: bool = False
    # A starting password is still in use; the app sends them to change it.
    must_change_password: bool = False
    # False for accounts that have only ever signed in through AakaarIO.
    has_password: bool = True
    # Linked to an AakaarIO account (can also arrive through "Continue with AakaarIO").
    aakaario_linked: bool = False
    # ORION plan of this workspace (None for operator workspaces).
    plan: str | None = None
    plan_expires_at: datetime | None = None
    entitlements: dict[str, Any] = {}
    # IANA zones: the person's own (None until set) and the workspace default.
    # `effective_timezone` is what ORION uses: theirs, else the workspace's, else Asia/Kolkata.
    timezone: str | None = None
    workspace_timezone: str | None = None
    effective_timezone: str = "Asia/Kolkata"


__all__ = [
    "LoginRequest",
    "PrincipalRead",
    "RefreshRequest",
    "RegisterRequest",
    "TokenPairResponse",
    "TokenResponse",
    "UserRead",
]
