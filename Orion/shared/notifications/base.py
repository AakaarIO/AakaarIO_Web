"""Notification dispatch.

Phase 1 ships the interface and a log-based implementation. Real channels
(email, Slack, webhooks, in-app) arrive with the phases that need them; every
caller written against `Notifier` keeps working when they do.
"""

from __future__ import annotations

import enum
import logging
import uuid
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from shared.audit.service import redact

logger = logging.getLogger("orion.notifications")


class Channel(str, enum.Enum):
    IN_APP = "in_app"
    EMAIL = "email"
    SLACK = "slack"
    WEBHOOK = "webhook"


class Severity(str, enum.Enum):
    INFO = "info"
    WARNING = "warning"
    CRITICAL = "critical"


@dataclass(frozen=True, slots=True)
class Notification:
    workspace_id: uuid.UUID
    channel: Channel
    severity: Severity
    subject: str
    body: str
    # Free-form context (run id, entity id, ...). Redacted before dispatch.
    metadata: dict[str, Any] = field(default_factory=dict)
    recipient_id: uuid.UUID | None = None
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))


class Notifier(ABC):
    """The contract every channel implementation satisfies."""

    @abstractmethod
    async def send(self, notification: Notification) -> None:
        """Deliver one notification.

        Implementations must not raise into the caller's happy path: a failed
        notification must never roll back the business operation that
        triggered it.
        """


class LoggingNotifier(Notifier):
    """Writes notifications to the application log.

    The Phase 1 default — it makes the call sites real and testable without
    pretending a delivery channel exists.
    """

    async def send(self, notification: Notification) -> None:
        # global_rule 6: metadata may carry worker output; scrub before logging.
        safe_metadata = redact(notification.metadata)
        logger.info(
            "notification channel=%s severity=%s workspace=%s subject=%s metadata=%s",
            notification.channel.value,
            notification.severity.value,
            notification.workspace_id,
            notification.subject,
            safe_metadata,
        )


class InMemoryNotifier(Notifier):
    """Collects notifications in a list. For tests and local inspection."""

    def __init__(self) -> None:
        self.sent: list[Notification] = []

    async def send(self, notification: Notification) -> None:
        self.sent.append(notification)

    def clear(self) -> None:
        self.sent.clear()


__all__ = [
    "Channel",
    "InMemoryNotifier",
    "LoggingNotifier",
    "Notification",
    "Notifier",
    "Severity",
]
