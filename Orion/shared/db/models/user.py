"""Workspace members.

The password hash is write-only at the schema layer (never serialised into a
Read schema) and is never logged — see global_rule 6.
"""

from __future__ import annotations

from sqlalchemy import Boolean, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class User(WorkspaceEntity):
    __tablename__ = "users"

    # Email is unique per workspace rather than globally: the same person may
    # legitimately belong to two tenants with one address.
    __table_args__ = (
        UniqueConstraint("workspace_id", "email", name="uq_users_workspace_id_email"),
    )

    email: Mapped[str] = mapped_column(String(320), nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(200), nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    # Bumped to revoke every outstanding token for this user (password change,
    # sign-out-everywhere, detected refresh-token reuse).
    token_version: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    # Set for accounts that only ever sign in through AakaarIO SSO.
    external_ref: Mapped[str | None] = mapped_column(String(120), nullable=True, index=True)

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<User {self.email}>"


__all__ = ["User"]
