"""Plain-text email through the deployment's SMTP account (ORION_SMTP_*)."""

from __future__ import annotations

import smtplib
from email.message import EmailMessage

from shared.config.settings import get_settings


def email_ready() -> bool:
    s = get_settings()
    return bool(s.smtp_host and s.smtp_from)


def send_email(to: str, subject: str, body: str) -> None:
    s = get_settings()
    if not email_ready():
        raise RuntimeError("Email isn't set up (ORION_SMTP_HOST / ORION_SMTP_FROM)")
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = s.smtp_from, to, subject
    msg.set_content(body)
    with smtplib.SMTP(str(s.smtp_host), s.smtp_port, timeout=20) as server:
        if s.smtp_port != 25:
            server.starttls()
        if s.smtp_user:
            server.login(s.smtp_user, s.smtp_password.get_secret_value())
        server.send_message(msg)


def welcome_body(
    *,
    name: str,
    workspace: str,
    workspace_id: str,
    role: str,
    url: str,
    email: str,
    password: str,
) -> str:
    return f"""Hi {name},

You've been added to {workspace} on ORION as {role}.

Sign in here: {url}
Email: {email}
Starting password: {password}
Workspace ID: {workspace_id}

Under "Workspace admin sign-in", enter your email and password. Add the
Workspace ID if ORION asks for it (only needed if you belong to more than one).

ORION will ask you to choose your own password the first time you sign in.
If you weren't expecting this, reply to this email and ignore the link.

The {workspace} team
"""


def workspace_id_body(*, name: str, workspace: str, workspace_id: str, url: str, email: str) -> str:
    """The sign-in details again, with the Workspace ID and without any password."""
    return f"""Hi {name},

Here are your sign-in details for {workspace} on ORION, now with the Workspace ID.

Sign in here: {url}
Email: {email}
Workspace ID: {workspace_id}

Under "Workspace admin sign-in", enter your email and your password. If you
haven't signed in yet, use the starting password from your welcome email; ORION
will then ask you to choose your own. Add the Workspace ID if ORION asks for it
(only needed if you belong to more than one).

This email has no password in it. If you weren't expecting it, ignore it.

The {workspace} team
"""


__all__ = ["email_ready", "send_email", "welcome_body", "workspace_id_body"]
