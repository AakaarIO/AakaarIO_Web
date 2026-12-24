"""The tenant root.

global_rule 2 deviation, consciously taken: `workspaces` does not carry a
`workspace_id` column. It *is* the workspace — a self-referential tenant
discriminator would be redundant and would let a row claim membership in a
different tenant than its own identity. Every other table carries it.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class Workspace(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "workspaces"

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    slug: Mapped[str] = mapped_column(String(100), nullable=False, unique=True, index=True)
    # "aakaario:user:<uid>" for a premium AakaarIO customer's own workspace,
    # provisioned on first SSO. Unique, so provisioning is idempotent.
    external_ref: Mapped[str | None] = mapped_column(String(120), nullable=True, unique=True)
    # ORION plan (orion_trial | orion_basic | orion_pro) and what it includes,
    # refreshed from AakaarIO on every SSO sign-in. NULL = internal/operator
    # workspace with no plan limits.
    plan: Mapped[str | None] = mapped_column(String(32), nullable=True)
    plan_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    entitlements: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default="{}")
    #: Choices an Admin makes about access, such as {"github_by_team": true}: the
    #: GitHub page only for teams given it (shared/aegis/team_access.py).
    access_settings: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default="{}")

    # Default IANA zone for members who haven't picked one; NULL = Asia/Kolkata.
    timezone: Mapped[str | None] = mapped_column(String(64), nullable=True)

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<Workspace {self.slug}>"


__all__ = ["Workspace"]
