from datetime import UTC, datetime

import pytest

from shared.notifications import account_mail, templates


def test_welcome_email_has_the_sign_in_details_and_no_workspace_id() -> None:
    mail = templates.welcome(
        name="Nia",
        workspace="AakaarIO",
        role="Employee",
        url="https://orion.aakaario.com/login",
        email="nia@example.com",
        password="Start-Here-123",
    )
    for body in (mail.text, mail.html):
        assert "nia@example.com" in body
        assert "Start-Here-123" in body
        assert "https://orion.aakaario.com/login" in body
        assert "Workspace ID" not in body
    assert "6-digit code" in mail.text


def test_code_email() -> None:
    mail = templates.code(code="042917", minutes=10, purpose="login")
    assert mail.subject.startswith("042917")
    assert "042917" in mail.text and "042917" in mail.html
    assert "Never share this code" in mail.text


def test_everything_from_outside_is_escaped() -> None:
    mail = templates.invitation(
        workspace='<script>alert("x")</script>',
        inviter="Eve <b>",
        role="Employee",
        email="nia@example.com",
        url='https://orion.aakaario.com/join#invite=abc"onmouseover="x',
        expires_at=datetime(2026, 12, 23, tzinfo=UTC),
    )
    assert "<script>" not in mail.html
    assert "Eve <b>" not in mail.html
    assert '"onmouseover="' not in mail.html


@pytest.mark.parametrize(
    ("requested", "expected"),
    [
        ("https://orion.aakaario.com", "https://orion.aakaario.com"),
        ("https://aakaario.com/crm", "https://aakaario.com/crm"),
        ("https://www.aakaario.com/crm/", "https://www.aakaario.com/crm"),
        ("http://localhost:3000", "http://localhost:3000"),
        ("https://evil.example.com", "https://aakaario.com/crm"),
        ("https://aakaario.com.evil.example", "https://aakaario.com/crm"),
        ("https://evilaakaario.com", "https://aakaario.com/crm"),
        ("http://orion.aakaario.com", "https://aakaario.com/crm"),
        ("https://user:pw@orion.aakaario.com", "https://aakaario.com/crm"),
        ("https://orion.aakaario.com/a/../b", "https://aakaario.com/crm"),
        ("javascript:alert(1)", "https://aakaario.com/crm"),
        (None, "https://aakaario.com/crm"),
    ],
)
def test_links_in_emails_only_point_at_our_own_hosts(
    monkeypatch: pytest.MonkeyPatch, requested: str | None, expected: str
) -> None:
    from shared.config.settings import get_settings

    monkeypatch.setattr(get_settings(), "aakaario_app_url", "https://aakaario.com")
    monkeypatch.setattr(get_settings(), "cors_origins", ["http://localhost:3000"])
    assert account_mail.app_base(requested) == expected


def test_device_names() -> None:
    chrome_win = (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/131.0 Safari/537.36"
    )
    safari_iphone = (
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 "
        "(KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
    )
    assert account_mail.device_of(chrome_win) == "Chrome on Windows"
    assert account_mail.device_of(safari_iphone) == "Safari on iPhone"
    assert account_mail.device_of(None) == "Unknown device"


def test_sign_in_welcome_greets_differently_and_escapes() -> None:
    at = datetime(2026, 12, 16, 9, 30, tzinfo=UTC)
    seen = set()
    for i in range(len(templates.GREETINGS)):
        mail = templates.signin_alert(
            name="Nia <b>Rao</b>",
            workspace="Acme & Co",
            at=at,
            ip="49.37.12.8",
            device="Chrome on Windows",
            method="Email, password and emailed code",
            url="https://orion.aakaario.com",
            glance=templates.Glance(due_today=3, overdue=1, new_leads=12),
            greeting=i,
        )
        seen.add(mail.subject)
        assert "<b>Rao</b>" not in mail.html and "Acme &amp; Co" in mail.html
        assert "Due today: 3" in mail.text and "New leads this week: 12" in mail.text
        assert "Sign-in details" in mail.text and "49.37.12.8" in mail.html
    assert len(seen) == len(templates.GREETINGS)  # every greeting is different
    assert any("revolution" in s.lower() for s in seen)


def test_emails_use_the_dark_orion_theme() -> None:
    mail = templates.code(code="482913", minutes=10, purpose="login")
    assert templates.PAGE in mail.html and templates.ORANGE in mail.html
    assert 'name="color-scheme" content="dark"' in mail.html


def test_emails_carry_the_orion_and_aakaario_logos(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    from shared.config.settings import get_settings

    monkeypatch.setattr(get_settings(), "aakaario_app_url", "https://aakaario.com/")
    mail = templates.code(code="482913", minutes=10, purpose="login")
    assert 'src="https://aakaario.com/email/orion-logo-animated.gif"' in mail.html
    assert "@keyframes" in mail.html and "prefers-reduced-motion" in mail.html
    assert 'src="https://aakaario.com/email/aakaario-mark.png"' in mail.html
    assert 'alt="ORION"' in mail.html  # readable when images are blocked
