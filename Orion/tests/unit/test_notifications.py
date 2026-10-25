"""Notification interface + stub implementations.

Acceptance: the Phase 1 stub satisfies the interface, and metadata is redacted
before it reaches a log (global_rule 6).
"""

from __future__ import annotations

import logging
import uuid

import pytest

from shared.audit.service import REDACTED
from shared.notifications.base import (
    Channel,
    InMemoryNotifier,
    LoggingNotifier,
    Notification,
    Notifier,
    Severity,
)


def _notification(**overrides: object) -> Notification:
    defaults: dict[str, object] = {
        "workspace_id": uuid.uuid4(),
        "channel": Channel.IN_APP,
        "severity": Severity.INFO,
        "subject": "Run finished",
        "body": "Pipeline customer-360 completed.",
    }
    defaults.update(overrides)
    return Notification(**defaults)  # type: ignore[arg-type]


async def test_in_memory_notifier_collects() -> None:
    notifier = InMemoryNotifier()
    await notifier.send(_notification(subject="first"))
    await notifier.send(_notification(subject="second"))

    assert [n.subject for n in notifier.sent] == ["first", "second"]

    notifier.clear()
    assert notifier.sent == []


async def test_stubs_satisfy_the_interface() -> None:
    for notifier in (InMemoryNotifier(), LoggingNotifier()):
        assert isinstance(notifier, Notifier)
        await notifier.send(_notification())  # must not raise


def test_notifier_cannot_be_instantiated_directly() -> None:
    with pytest.raises(TypeError):
        Notifier()  # type: ignore[abstract]


async def test_logging_notifier_redacts_metadata(caplog: pytest.LogCaptureFixture) -> None:
    """A credential in notification metadata must not reach the log."""
    leaked = "ak_live_do_not_log_me"
    with caplog.at_level(logging.INFO, logger="orion.notifications"):
        await LoggingNotifier().send(_notification(metadata={"run_id": "r-1", "api_key": leaked}))

    output = caplog.text
    assert leaked not in output
    assert REDACTED in output
    assert "r-1" in output  # non-secret context survives


async def test_notification_defaults_are_sane() -> None:
    notification = _notification()
    assert notification.metadata == {}
    assert notification.recipient_id is None
    assert notification.created_at.tzinfo is not None  # timezone-aware
