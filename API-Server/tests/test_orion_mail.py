"""ORION's emails go out through AakaarIO: POST /api/v1/app/orion/mail."""
from __future__ import annotations

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from slowapi.errors import RateLimitExceeded

import app.api.orion as orion_api
from app.core.config import limiter, rate_limit_handler

URL = "/api/v1/app/orion/mail"
SECRET = "s" * 64
MAIL = {"to": "nia@example.com", "subject": "482913 is your ORION sign-in code",
        "text": "Your code is 482913", "html": "<p>Your code is <b>482913</b></p>"}


@pytest.fixture
def sent(monkeypatch):
    out: list[tuple] = []
    monkeypatch.setattr(orion_api.mailer, "send_email", lambda *a: out.append(a))
    monkeypatch.setattr(orion_api, "ORION_MAIL_SECRET", SECRET)
    return out


@pytest.fixture
def c():
    limiter.reset()
    app = FastAPI()
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, rate_limit_handler)
    orion_api.install(app)
    return TestClient(app)


def auth(secret: str = SECRET) -> dict[str, str]:
    return {"Authorization": f"Bearer {secret}"}


def test_orion_sends_through_aakaario(c, sent):
    r = c.post(URL, json=MAIL, headers=auth())
    assert r.status_code == 202 and r.json() == {"sent": True}
    to, subject, text, html, from_name = sent[0]
    assert (to, subject, text, html) == (MAIL["to"], MAIL["subject"], MAIL["text"], MAIL["html"])
    assert from_name == "ORION by AakaarIO"


@pytest.mark.parametrize("headers", [{}, auth("wrong"), {"Authorization": SECRET}, auth(SECRET + "x")])
def test_only_orion_holds_the_secret(c, sent, headers):
    r = c.post(URL, json=MAIL, headers=headers)
    assert r.status_code == 401
    assert sent == []


def test_off_until_the_secret_is_set(c, sent, monkeypatch):
    monkeypatch.setattr(orion_api, "ORION_MAIL_SECRET", "")
    assert c.post(URL, json=MAIL, headers=auth("")).status_code == 503
    assert c.post(URL, json=MAIL, headers=auth()).status_code == 503
    assert sent == []


def test_no_header_injection_and_bad_addresses_refused(c, sent):
    r = c.post(URL, json={**MAIL, "subject": "Hi\r\nBcc: all@example.com"}, headers=auth())
    assert r.status_code == 202
    assert "\n" not in sent[0][1] and "\r" not in sent[0][1]
    for to in ("not-an-email", "a@example.com\r\nBcc: b@example.com", "a@example.com, b@example.com"):
        assert c.post(URL, json={**MAIL, "to": to}, headers=auth()).status_code == 422
    assert len(sent) == 1


def test_a_mail_server_failure_is_reported(c, monkeypatch):
    monkeypatch.setattr(orion_api, "ORION_MAIL_SECRET", SECRET)

    def boom(*_a):
        raise OSError("connection refused")

    monkeypatch.setattr(orion_api.mailer, "send_email", boom)
    r = c.post(URL, json=MAIL, headers=auth())
    assert r.status_code == 502 and r.json()["code"] == "MAIL_FAILED"


def test_plain_send_email_still_works_for_old_callers(monkeypatch):
    from app.core import email

    captured = {}

    class FakeSMTP:
        def __init__(self, *a, **k): pass
        def starttls(self): pass
        def login(self, *a): pass
        def sendmail(self, frm, to, raw): captured.update(frm=frm, to=to, raw=raw)
        def quit(self): pass

    monkeypatch.setattr(email, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(email, "SMTP_USER", "hello@aakaario.com")
    monkeypatch.setattr(email.smtplib, "SMTP", FakeSMTP)
    email.send_email("nia@example.com", "Hi", "plain body")
    assert "text/plain" in captured["raw"] and "text/html" not in captured["raw"]
    email.send_email("nia@example.com", "Hi", "plain body", "<p>html body</p>", "ORION by AakaarIO")
    assert "multipart/alternative" in captured["raw"] and "text/html" in captured["raw"]
    assert "ORION by AakaarIO" in captured["raw"]


ICS = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nUID:x\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"


def test_a_meeting_invite_travels_with_the_email(c, monkeypatch):
    out: list[tuple] = []
    monkeypatch.setattr(orion_api.mailer, "send_email", lambda *a, **k: out.append((a, k)))
    monkeypatch.setattr(orion_api, "ORION_MAIL_SECRET", SECRET)
    r = c.post(URL, json={**MAIL, "calendar": {"method": "REQUEST", "ics": ICS}}, headers=auth())
    assert r.status_code == 202
    args, kwargs = out[0]
    assert args[0] == MAIL["to"] and kwargs == {"calendar": ("REQUEST", ICS)}


@pytest.mark.parametrize("calendar", [
    {"method": "PUBLISH", "ics": ICS},                       # only invites and cancellations
    {"method": "REQUEST", "ics": "<script>not a calendar" * 3},  # only iCalendar text
])
def test_the_relay_carries_nothing_but_calendar_invites(c, sent, calendar):
    assert c.post(URL, json={**MAIL, "calendar": calendar}, headers=auth()).status_code == 422
    assert sent == []


def test_an_invite_is_inline_and_attached(monkeypatch):
    import smtplib
    from email import message_from_string
    from app.core import email as mailer

    sent: list[str] = []

    class FakeSMTP:
        def __init__(self, *a, **k): pass
        def starttls(self): pass
        def login(self, *a): pass
        def sendmail(self, _from, _to, raw): sent.append(raw)
        def quit(self): pass

    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)
    monkeypatch.setattr(mailer, "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(mailer, "SMTP_USER", "orion@example.com")
    mailer.send_email("nia@example.com", "Invitation", "text", "<p>html</p>", "ORION", calendar=("REQUEST", ICS))
    msg = message_from_string(sent[0])
    parts = [(p.get_content_type(), p.get_param("method"), p.get_filename()) for p in msg.walk()]
    assert ("text/calendar", "REQUEST", None) in parts
    assert ("text/calendar", "REQUEST", "invite.ics") in parts
    assert ("text/plain", None, None) in parts and ("text/html", None, None) in parts
