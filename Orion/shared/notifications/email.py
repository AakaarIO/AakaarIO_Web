"""Email for ORION: through AakaarIO's mail relay, or directly over SMTP.

AakaarIO first (ORION_AAKAARIO_MAIL_URL + ORION_AAKAARIO_MAIL_SECRET): ORION
then needs no mail account of its own. Without it, the deployment's SMTP
account (ORION_SMTP_*) is used. Messages are plain text with an HTML
alternative (templates.py), so every client shows something readable.
"""

from __future__ import annotations

import smtplib
from email.message import EmailMessage
from email.utils import formataddr, make_msgid

import httpx

from shared.config.settings import get_settings
from shared.notifications.templates import Email


class MailRefused(Exception):
    """The address or message was refused; trying again won't help."""


class MailUnavailable(Exception):
    """The mail service couldn't be reached or failed; worth trying again later."""


def _relay() -> tuple[str, str] | None:
    s = get_settings()
    secret = s.aakaario_mail_secret.get_secret_value()
    return (s.aakaario_mail_url, secret) if s.aakaario_mail_url and secret else None


def email_ready() -> bool:
    s = get_settings()
    return _relay() is not None or bool(s.smtp_host and s.smtp_from)


def _via_aakaario(
    url: str,
    secret: str,
    to: str,
    subject: str,
    body: str,
    html: str | None,
    calendar: tuple[str, str] | None = None,
) -> None:
    payload: dict[str, object] = {"to": to, "subject": subject, "text": body, "html": html}
    if calendar:
        payload["calendar"] = {"method": calendar[0], "ics": calendar[1]}
    try:
        r = httpx.post(
            url,
            json=payload,
            headers={"Authorization": f"Bearer {secret}"},
            timeout=30,
        )
    except httpx.HTTPError as exc:
        raise MailUnavailable("AakaarIO's mail relay couldn't be reached") from exc
    if r.status_code in (400, 422):
        raise MailRefused("AakaarIO refused the email")
    if r.status_code >= 300:
        raise MailUnavailable(f"AakaarIO's mail relay answered {r.status_code}")


def _via_smtp(
    to: str, subject: str, body: str, html: str | None, calendar: tuple[str, str] | None = None
) -> None:
    s = get_settings()
    sender = str(s.smtp_from)
    msg = EmailMessage()
    msg["From"] = sender if "<" in sender else formataddr(("ORION by AakaarIO", sender))
    msg["To"], msg["Subject"] = to, subject
    msg["Message-ID"] = make_msgid(domain=sender.rpartition("@")[2].strip(">") or None)
    msg["Auto-Submitted"] = "auto-generated"
    msg.set_content(body)
    if html:
        msg.add_alternative(html, subtype="html")
    if calendar:
        # inline (Gmail/Outlook show "Add to calendar") and as invite.ics for the rest
        method, ics = calendar
        msg.add_alternative(ics, subtype="calendar", params={"method": method})
        msg.add_attachment(
            ics.encode("utf-8"),
            maintype="text",
            subtype="calendar",
            filename="invite.ics",
            params={"method": method},
        )
    try:
        with smtplib.SMTP(str(s.smtp_host), s.smtp_port, timeout=20) as server:
            if s.smtp_port != 25:
                server.starttls()
            if s.smtp_user:
                server.login(s.smtp_user, s.smtp_password.get_secret_value())
            server.send_message(msg)
    except (
        smtplib.SMTPRecipientsRefused,
        smtplib.SMTPSenderRefused,
        smtplib.SMTPAuthenticationError,
    ) as exc:
        raise MailRefused("The mail server refused this email") from exc
    except (OSError, smtplib.SMTPException) as exc:
        raise MailUnavailable("The mail server couldn't be reached") from exc


def send_email(
    to: str,
    subject: str,
    body: str,
    html: str | None = None,
    calendar: tuple[str, str] | None = None,
) -> None:
    """Send one email (blocking: call it from a thread). Raises MailRefused or
    MailUnavailable, or RuntimeError when no way to send is set up."""
    subject = " ".join(subject.split())[:200]
    relay = _relay()
    if relay:
        _via_aakaario(*relay, to, subject, body, html, calendar)
        return
    s = get_settings()
    if not (s.smtp_host and s.smtp_from):
        raise RuntimeError("Email isn't set up (ORION_AAKAARIO_MAIL_URL or ORION_SMTP_HOST)")
    if calendar:
        _via_smtp(to, subject, body, html, calendar)
    else:
        _via_smtp(to, subject, body, html)


def send(to: str, email: Email) -> None:
    if email.calendar:
        send_email(to, email.subject, email.text, email.html, email.calendar)
    else:
        send_email(to, email.subject, email.text, email.html)


__all__ = ["MailRefused", "MailUnavailable", "email_ready", "send", "send_email"]
