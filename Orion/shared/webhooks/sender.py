"""HMAC-signs and POSTs a webhook payload. `send` is the one function
`workers.webhook_worker`'s delivery pipeline calls as its `write` stage —
injectable (see `HttpSender`'s constructor) so tests can substitute a fake
transport instead of a real network call, the same dependency-injection
shape `WarehouseAdapter`/`Connector` use.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import time
import uuid
from typing import Protocol


class WebhookDeliveryError(Exception):
    """The endpoint did not return a 2xx status."""


class Transport(Protocol):
    def post(self, url: str, *, content: bytes, headers: dict[str, str]) -> int:
        """Send the request; return the response status code."""


def sign(secret: str, body: bytes, timestamp: int | None = None) -> str:
    """HMAC-SHA256 over "<unix-ts>.<body>" (or the bare body when no
    timestamp is given, for old receivers). Signing the timestamp is what
    lets a receiver reject a captured request replayed later."""
    message = body if timestamp is None else str(timestamp).encode() + b"." + body
    return hmac.new(secret.encode("utf-8"), message, hashlib.sha256).hexdigest()


class HttpSender:
    """The real transport, via `httpx`. Kept as a thin wrapper so
    `send()` itself stays transport-agnostic and testable with a fake."""

    def __init__(self, *, timeout: float = 10.0) -> None:
        self._timeout = timeout

    def post(self, url: str, *, content: bytes, headers: dict[str, str]) -> int:
        # DNS-pinned, public addresses only, no redirects (security review F12):
        # a webhook URL is a tenant's choice, re-resolved at send time.
        from shared.net.egress import EgressError, guarded_stream

        try:
            with guarded_stream("POST", url, content=content, headers=headers, timeout=self._timeout, follow_redirects=False) as response:
                return response.status_code
        except EgressError as exc:
            raise WebhookDeliveryError(str(exc)) from exc


def send(url: str, payload: dict[str, object], *, secret: str, transport: Transport) -> None:
    from shared.webhooks.url_guard import check_url

    check_url(url)  # again at send time: DNS may have changed since creation
    payload = {"delivery_id": str(payload.get("delivery_id") or uuid.uuid4()), **payload}
    body = json.dumps(payload).encode("utf-8")
    timestamp = int(time.time())
    headers = {
        "Content-Type": "application/json",
        "X-Orion-Signature": sign(secret, body, timestamp),
        "X-Orion-Timestamp": str(timestamp),
        "X-Orion-Delivery": str(payload["delivery_id"]),
    }
    status_code = transport.post(url, content=body, headers=headers)
    if not 200 <= status_code < 300:
        raise WebhookDeliveryError(f"webhook endpoint returned {status_code}")


__all__ = ["HttpSender", "Transport", "WebhookDeliveryError", "send", "sign"]
