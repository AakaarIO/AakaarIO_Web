"""`WebhookSubscription` — a tenant-configured HTTP endpoint plus the
event types it wants delivered to it. Delivery itself (retry, backoff,
DLQ) is `workers.webhook_worker`'s job, reusing the exact same
`consume_topic` retry/DLQ mechanism the streaming consumer uses (Phase 8)
— a subscription only needs to describe *where* and *what*, not *how*.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import Boolean, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class WebhookSubscription(WorkspaceEntity):
    __tablename__ = "webhook_subscriptions"

    url: Mapped[str] = mapped_column(String(2000), nullable=False)
    event_types: Mapped[list[str]] = mapped_column(JSONB, nullable=False, server_default="[]")
    # HMAC-SHA256 signing secret for the `X-Orion-Signature` header — never
    # returned by a read endpoint after creation, same redaction discipline
    # as a DataSource's credential.
    secret: Mapped[str] = mapped_column(String(200), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    metadata_: Mapped[dict[str, Any]] = mapped_column(
        "metadata", JSONB, nullable=False, server_default="{}"
    )

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<WebhookSubscription {self.url}>"


__all__ = ["WebhookSubscription"]
