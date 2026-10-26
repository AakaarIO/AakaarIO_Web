"""A connection to an external provider (HubSpot, …) for one workspace.

Credentials are stored only as `shared.security.vault` ciphertext and are
never returned by any endpoint. `last_check_*` records the last *verified*
call to the provider — a connection is shown healthy only from that.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import Boolean, DateTime, LargeBinary, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class IntegrationConnection(WorkspaceEntity):
    __tablename__ = "integration_connections"
    __table_args__ = (UniqueConstraint("workspace_id", "provider", name="uq_integration_connections_ws_provider"),)

    provider: Mapped[str] = mapped_column(String(40), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="connected")
    scopes: Mapped[list[Any]] = mapped_column(JSONB, nullable=False, server_default="[]")
    encrypted_credential: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    external_account: Mapped[str | None] = mapped_column(String(200), nullable=True)
    connected_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_check_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_check_ok: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)


__all__ = ["IntegrationConnection"]
