from __future__ import annotations

import pytest

from shared.webhooks.sender import WebhookDeliveryError, send, sign


class _RecordingTransport:
    def __init__(self, status_code: int) -> None:
        self.status_code = status_code
        self.calls: list[tuple[str, bytes, dict[str, str]]] = []

    def post(self, url: str, *, content: bytes, headers: dict[str, str]) -> int:
        self.calls.append((url, content, headers))
        return self.status_code


def test_send_signs_the_payload_with_hmac_sha256() -> None:
    transport = _RecordingTransport(200)
    send("https://x.example/hook", {"a": 1}, secret="shh", transport=transport)

    url, content, headers = transport.calls[0]
    assert url == "https://x.example/hook"
    # The timestamp is signed too, so a captured delivery cannot be replayed later.
    assert headers["X-Orion-Signature"] == sign("shh", content, int(headers["X-Orion-Timestamp"]))
    assert headers["X-Orion-Signature"] != sign("shh", content)
    assert headers["X-Orion-Delivery"]


def test_send_raises_on_non_2xx() -> None:
    with pytest.raises(WebhookDeliveryError):
        send("https://x.example/hook", {}, secret="s", transport=_RecordingTransport(500))


def test_send_succeeds_on_2xx() -> None:
    send("https://x.example/hook", {}, secret="s", transport=_RecordingTransport(204))


def test_different_secrets_produce_different_signatures() -> None:
    body = b'{"a": 1}'
    assert sign("secret1", body) != sign("secret2", body)
