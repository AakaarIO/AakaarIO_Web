"""ORION's transactional emails: one branded layout, a plain-text twin for each.

Every value is HTML-escaped before it goes into the markup, and links are
only ever built by the server. The layout is table-based with inline styles,
because that is what Gmail, Outlook and Apple Mail all render the same way.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta, timezone
from html import escape

BRAND = "#FF6B00"
INK = "#18181b"
MUTED = "#52525b"
FAINT = "#a1a1aa"
LINE = "#e4e4e7"
IST = timezone(timedelta(hours=5, minutes=30), "IST")
FONT = "-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif"
MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"


@dataclass(frozen=True, slots=True)
class Email:
    subject: str
    text: str
    html: str


def _when(at: datetime) -> str:
    at = at.astimezone(UTC)
    ist = at.astimezone(IST)
    return f"{ist:%d %b %Y, %H:%M} IST ({at:%H:%M} UTC)"


def _button(label: str, url: str) -> str:
    link = (
        "display:inline-block;padding:13px 28px;"
        f"font:600 15px/1 {FONT};color:#ffffff;text-decoration:none;border-radius:999px"
    )
    return (
        '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0 8px">'
        f'<tr><td style="border-radius:999px;background:{BRAND}">'
        f'<a href="{escape(url, quote=True)}" style="{link}">{escape(label)}</a>'
        "</td></tr></table>"
    )


def _code_box(code: str) -> str:
    style = (
        f"margin:24px 0 8px;padding:18px 0;border:1px solid {LINE};border-radius:14px;"
        f"background:#fafafa;text-align:center;font:700 34px/1 {MONO};"
        f"letter-spacing:10px;color:{INK}"
    )
    return f'<div style="{style}">{escape(code)}</div>'


def _facts(rows: list[tuple[str, str]]) -> str:
    key = f"padding:8px 0;color:{MUTED};width:38%;vertical-align:top"
    value = f"padding:8px 0;color:{INK};font-weight:600"
    cells = "".join(
        f'<tr><td style="{key}">{escape(k)}</td><td style="{value}">{escape(v)}</td></tr>'
        for k, v in rows
    )
    table = (
        f"margin:20px 0 4px;border-top:1px solid {LINE};border-bottom:1px solid {LINE};"
        f"font:14px/1.4 {FONT}"
    )
    return f'<table role="presentation" width="100%" style="{table}">{cells}</table>'


def _p(text: str, *, small: bool = False) -> str:
    size, color = ("13px", MUTED) if small else ("15px", INK)
    return f'<p style="margin:14px 0 0;font-size:{size};line-height:1.6;color:{color}">{text}</p>'


def _layout(*, preheader: str, title: str, body: str, footer: str) -> str:
    grid = 'role="presentation" width="100%" cellpadding="0" cellspacing="0"'
    brand = f"padding:0 4px 18px;font:800 20px/1 {FONT};letter-spacing:3px;color:{INK}"
    by = f"font-weight:500;font-size:12px;letter-spacing:0;color:{FAINT}"
    card = (
        f"background:#ffffff;border:1px solid {LINE};border-radius:18px;"
        f"padding:36px 36px 32px;font-family:{FONT}"
    )
    bar = f"height:4px;width:44px;border-radius:4px;background:{BRAND};margin-bottom:22px"
    foot = f"padding:20px 8px 0;font:12px/1.6 {FONT};color:{FAINT};text-align:center"
    hidden = "display:none;max-height:0;overflow:hidden;opacity:0"
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><title>{escape(title)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f5">
<div style="{hidden}">{escape(preheader)}</div>
<table {grid} style="background:#f4f4f5"><tr><td align="center" style="padding:32px 12px">
<table {grid} style="max-width:560px">
<tr><td style="{brand}"><span style="color:{BRAND}">&#9679;</span> ORION
<span style="{by}">by AakaarIO</span></td></tr>
<tr><td style="{card}">
<div style="{bar}"></div>
<h1 style="margin:0;font-size:22px;line-height:1.3;color:{INK}">{escape(title)}</h1>
{body}
</td></tr>
<tr><td style="{foot}">{footer}<br>
ORION by AakaarIO &middot; This is an automated message; replies aren't read.</td></tr>
</table></td></tr></table></body></html>"""


# ── the emails ────────────────────────────────────────────────────────────


def invitation(
    *,
    workspace: str,
    inviter: str,
    role: str,
    email: str,
    url: str,
    expires_at: datetime,
) -> Email:
    subject = f"{inviter} invited you to {workspace} on ORION"
    html = _layout(
        preheader=f"Join {workspace} on ORION as {role}.",
        title=f"Join {workspace} on ORION",
        body=(
            _p(
                f"<strong>{escape(inviter)}</strong> invited you to work in "
                f"<strong>{escape(workspace)}</strong> on ORION, the CRM by AakaarIO."
            )
            + _facts([("Your email", email), ("Your level", role), ("Expires", _when(expires_at))])
            + _button("Accept invitation", url)
            + _p(
                "You'll choose your password, then confirm it with a code we email you. "
                "No AakaarIO account needed.",
                small=True,
            )
            + _p(
                "Button not working? Copy this link into your browser:<br>"
                f'<a href="{escape(url, quote=True)}" style="color:{BRAND};word-break:break-all">'
                f"{escape(url)}</a>",
                small=True,
            )
        ),
        footer=f"Sent to {escape(email)} because {escape(inviter)} invited this address. "
        "If you weren't expecting it, you can ignore this email.",
    )
    text = f"""{inviter} invited you to {workspace} on ORION.

Your email: {email}
Your level: {role}
Expires: {_when(expires_at)}

Accept the invitation:
{url}

You'll choose your password, then confirm it with a code we email you.
If you weren't expecting this, ignore this email.

ORION by AakaarIO
"""
    return Email(subject, text, html)


def code(*, code: str, minutes: int, purpose: str, workspace: str | None = None) -> Email:
    joining = purpose == "invite"
    subject = f"{code} is your ORION {'confirmation' if joining else 'sign-in'} code"
    lead = (
        "Enter this code to confirm your email and join "
        f"<strong>{escape(workspace or '')}</strong>."
        if joining
        else "Enter this code on the ORION sign-in page to finish signing in."
    )
    html = _layout(
        preheader=f"Your code is {code}. It expires in {minutes} minutes.",
        title="Confirm your email" if joining else "Your sign-in code",
        body=(
            _p(lead)
            + _code_box(code)
            + _p(f"It expires in {minutes} minutes and works once.", small=True)
            + _p(
                "<strong>Never share this code.</strong> Nobody from ORION or AakaarIO will "
                "ever ask for it.",
                small=True,
            )
            + (
                ""
                if joining
                else _p(
                    "Didn't try to sign in? Someone knows your ORION password. "
                    "Change it from your profile, or ask your workspace admin to reset it.",
                    small=True,
                )
            )
        ),
        footer="You received this because someone entered this address on ORION.",
    )
    purpose_line = (
        f"Enter it to confirm your email and join {workspace} on ORION."
        if joining
        else "Enter it on the ORION sign-in page to finish signing in."
    )
    text = f"""Your ORION {"confirmation" if joining else "sign-in"} code is:

    {code}

{purpose_line}
It expires in {minutes} minutes and works once.
Never share this code. Nobody from ORION or AakaarIO will ever ask for it.
{"" if joining else "Didn't try to sign in? Someone knows your ORION password. Change it now."}
"""
    return Email(subject, text, html)


def welcome(*, name: str, workspace: str, role: str, url: str, email: str, password: str) -> Email:
    subject = f"Welcome to {workspace} on ORION"
    html = _layout(
        preheader=f"Your ORION account in {workspace} is ready.",
        title=f"Welcome to {workspace}",
        body=(
            _p(f"Hi {escape(name)}, your ORION account is ready.")
            + _facts([("Email", email), ("Starting password", password), ("Level", role)])
            + _button("Sign in to ORION", url)
            + _p(
                "Enter your email and password, press <strong>Verify</strong>, then type the "
                "6-digit code we email you. The first time, ORION asks you to choose your own "
                "password.",
                small=True,
            )
        ),
        footer=f"Sent to {escape(email)} by the {escape(workspace)} team.",
    )
    text = f"""Hi {name},

You've been added to {workspace} on ORION as {role}.

Sign in here: {url}
Email: {email}
Starting password: {password}

Enter your email and password and press Verify. ORION then emails you a
6-digit code; enter it to finish signing in. The first time, ORION will
also ask you to choose your own password.

The {workspace} team
"""
    return Email(subject, text, html)


def joined(*, name: str, workspace: str, role: str, url: str) -> Email:
    subject = f"You've joined {workspace} on ORION"
    html = _layout(
        preheader=f"You're in. Welcome to {workspace}.",
        title=f"Welcome to {workspace}",
        body=(
            _p(f"Hi {escape(name)}, your account is ready and you're signed in.")
            + _facts([("Workspace", workspace), ("Level", role)])
            + _button("Open ORION", url)
            + _p(
                "Next time, sign in with your email and password, then the 6-digit code we "
                "email you.",
                small=True,
            )
        ),
        footer="You received this because you joined a workspace on ORION.",
    )
    text = f"""Hi {name},

You've joined {workspace} on ORION as {role}.
Open ORION: {url}

Next time, sign in with your email and password, then the 6-digit code we email you.
"""
    return Email(subject, text, html)


def signin_alert(
    *, name: str, workspace: str, at: datetime, ip: str, device: str, method: str, url: str
) -> Email:
    subject = "New sign-in to your ORION account"
    html = _layout(
        preheader=f"Signed in to {workspace} at {_when(at)}.",
        title="New sign-in to ORION",
        body=(
            _p(f"Hi {escape(name)}, your account was just used to sign in.")
            + _facts(
                [
                    ("Workspace", workspace),
                    ("When", _when(at)),
                    ("Device", device),
                    ("IP address", ip),
                    ("Signed in with", method),
                ]
            )
            + _p("If this was you, there's nothing to do.")
            + _p(
                "<strong>Not you?</strong> Change your password now: that also signs out "
                "every other session. Then tell your workspace admin.",
                small=True,
            )
            + _button("Review my account", url)
        ),
        footer="We send this for every new device or network that signs in to your account.",
    )
    text = f"""Hi {name},

Your ORION account was just used to sign in.

Workspace: {workspace}
When: {_when(at)}
Device: {device}
IP address: {ip}
Signed in with: {method}

If this was you, there's nothing to do.
Not you? Change your password now (that signs out every other session),
then tell your workspace admin: {url}
"""
    return Email(subject, text, html)


__all__ = ["Email", "code", "invitation", "joined", "signin_alert", "welcome"]
