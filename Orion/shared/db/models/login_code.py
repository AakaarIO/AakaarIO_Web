"""Email sign-in codes: the second step after a correct password.

Not tenant-scoped: at this point nobody is signed in and the same email may
belong to several workspaces. The row records which accounts the password
opened (and their token_version then), so the code can only ever open those.
Only hashes are stored: the challenge (sha256) and the code (HMAC).
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, SmallInteger, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class LoginCode(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "login_codes"

    challenge_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    email: Mapped[str] = mapped_column(String(320), nullable=False, index=True)
    code_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    # {user_id: token_version at the time the password was checked}
    accounts: Mapped[dict[str, int]] = mapped_column(JSONB, nullable=False)
    attempts: Mapped[int] = mapped_column(
        SmallInteger, nullable=False, default=0, server_default="0"
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ip: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # "login" (password sign-in) or "invite" (joining from an invitation).
    purpose: Mapped[str] = mapped_column(
        String(20), nullable=False, default="login", server_default="login"
    )
    # For "invite": which invitation, the chosen name and the new password's hash.
    payload: Mapped[dict[str, str] | None] = mapped_column(JSONB, nullable=True)


__all__ = ["LoginCode"]
