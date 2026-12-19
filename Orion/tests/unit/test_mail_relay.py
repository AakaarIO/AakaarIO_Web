"""ORION hands its emails to AakaarIO; SMTP is only the fallback."""

from __future__ import annotations

from typing import Any

import httpx
import pytest
from pydantic import SecretStr

from shared.config.settings import get_settings
from shared.notifications import email as mail

URL = "http://aakaario-api:8000/api/v1/app/orion/mail"


@pytest.fixture
def relay(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    calls: list[dict[str, Any]] = []
    s = get_settings()
    monkeypatch.setattr(s, "aakaario_mail_url", URL)
    monkeypatch.setattr(s, "aakaario_mail_secret", SecretStr("relay-secret"))
    monkeypatch.setattr(s, "smtp_host", None)
    monkeypatch.setattr(s, "smtp_from", None)

    def post(url: str, **kw: Any) -> httpx.Response:
        calls.append({"url": url, **kw})
        return httpx.Response(calls[-1].get("status", 202), json={"sent": True})

    monkeypatch.setattr(mail.httpx, "post", post)
    return calls


def test_everything_goes_through_aakaario(relay: list[dict[str, Any]]) -> None:
    assert mail.email_ready()
    mail.send_email("nia@example.com", "Your\r\ncode", "text body", "<p>html</p>")
    call = relay[0]
    assert call["url"] == URL
    assert call["headers"] == {"Authorization": "Bearer relay-secret"}
    assert call["json"] == {
        "to": "nia@example.com",
        "subject": "Your code",
        "text": "text body",
        "html": "<p>html</p>",
    }


@pytest.mark.parametrize(
    ("status", "error"),
    [(422, mail.MailRefused), (401, mail.MailUnavailable), (502, mail.MailUnavailable)],
)
def test_relay_answers_become_clear_errors(
    monkeypatch: pytest.MonkeyPatch, relay: list[dict[str, Any]], status: int, error: type
) -> None:
    monkeypatch.setattr(mail.httpx, "post", lambda *a, **k: httpx.Response(status))
    with pytest.raises(error):
        mail.send_email("nia@example.com", "Hi", "body")


def test_relay_down_is_retryable(
    monkeypatch: pytest.MonkeyPatch, relay: list[dict[str, Any]]
) -> None:
    def down(*_a: Any, **_k: Any) -> httpx.Response:
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(mail.httpx, "post", down)
    with pytest.raises(mail.MailUnavailable):
        mail.send_email("nia@example.com", "Hi", "body")


def test_smtp_only_when_the_relay_is_not_set(monkeypatch: pytest.MonkeyPatch) -> None:
    s = get_settings()
    monkeypatch.setattr(s, "aakaario_mail_url", URL)
    monkeypatch.setattr(s, "aakaario_mail_secret", SecretStr(""))  # half set up = off
    monkeypatch.setattr(s, "smtp_host", None)
    monkeypatch.setattr(s, "smtp_from", None)
    assert not mail.email_ready()
    with pytest.raises(RuntimeError):
        mail.send_email("nia@example.com", "Hi", "body")

    used: list[tuple[Any, ...]] = []
    monkeypatch.setattr(s, "smtp_host", "smtp.example.com")
    monkeypatch.setattr(s, "smtp_from", "crm@example.com")
    monkeypatch.setattr(mail, "_via_smtp", lambda *a: used.append(a))
    assert mail.email_ready()
    mail.send_email("nia@example.com", "Hi", "body")
    assert used == [("nia@example.com", "Hi", "body", None)]


ICS = (
    "BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nUID:x\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
)


def test_a_meeting_invite_goes_to_aakaario_with_the_email(relay: list[dict[str, Any]]) -> None:
    from shared.notifications.templates import Email

    mail.send("nia@example.com", Email("Invitation", "text", "<p>html</p>", ("REQUEST", ICS)))
    assert relay[0]["json"]["calendar"] == {"method": "REQUEST", "ics": ICS}


def test_without_an_invite_nothing_extra_is_sent(relay: list[dict[str, Any]]) -> None:
    from shared.notifications.templates import Email

    mail.send("nia@example.com", Email("Code", "text", "<p>html</p>"))
    assert "calendar" not in relay[0]["json"]


def test_smtp_puts_the_invite_inline_and_attached(monkeypatch: pytest.MonkeyPatch) -> None:
    import smtplib
    from email.message import EmailMessage

    s = get_settings()
    monkeypatch.setattr(s, "aakaario_mail_url", None)
    monkeypatch.setattr(s, "smtp_host", "smtp.example.com")
    monkeypatch.setattr(s, "smtp_from", "orion@example.com")
    monkeypatch.setattr(s, "smtp_user", None)
    sent: list[EmailMessage] = []

    class FakeSMTP:
        def __init__(self, *a: Any, **k: Any) -> None: ...
        def __enter__(self) -> FakeSMTP:
            return self

        def __exit__(self, *a: Any) -> None: ...
        def starttls(self) -> None: ...
        def send_message(self, msg: EmailMessage) -> None:
            sent.append(msg)

    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)
    mail.send_email("nia@example.com", "Invitation", "text", "<p>html</p>", ("REQUEST", ICS))
    parts = [
        (p.get_content_type(), p.get_param("method"), p.get_filename()) for p in sent[0].walk()
    ]
    assert ("text/calendar", "REQUEST", None) in parts
    assert ("text/calendar", "REQUEST", "invite.ics") in parts
