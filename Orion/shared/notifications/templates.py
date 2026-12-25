"""ORION's transactional emails, in the product's own look: near-black
surfaces, ORION orange, and a plain-text twin for every message.

Every value is HTML-escaped before it goes into the markup, and links are
only ever built by the server. The layout is table-based with inline styles
and bgcolor fallbacks, because that is what Gmail, Outlook and Apple Mail
all render the same way. The page declares a dark colour scheme so mail
apps keep the dark design instead of inverting it.
"""

from __future__ import annotations

import secrets
from dataclasses import dataclass
from datetime import UTC, datetime
from html import escape

from shared.config.settings import get_settings
from shared.timezones import abbreviation, zone

# The ORION palette (apps/web globals.css).
ORANGE = "#FF6B00"
ORANGE_SOFT = "#FFB347"
PAGE = "#060607"
CARD = "#111114"
WELL = "#0A0A0C"
LINE = "#26262B"
TEXT = "#E6E6EA"
HEAD = "#FAFAFA"
MUTED = "#A1A1AA"
FAINT = "#71717A"
ON_ORANGE = "#160800"

FONT = "-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif"
MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"


@dataclass(frozen=True, slots=True)
class Email:
    subject: str
    text: str
    html: str
    #: (method, iCalendar text) for a meeting invite or cancellation.
    calendar: tuple[str, str] | None = None


@dataclass(frozen=True, slots=True)
class Glance:
    """'Your day at a glance' numbers for the sign-in email."""

    due_today: int = 0
    overdue: int = 0
    new_leads: int = 0


# Motion for the mail apps that play CSS animation (Apple Mail, iOS, Samsung,
# Outlook.com). Everywhere else the inline styles already show the finished
# design, so nothing depends on it; reduced-motion settings switch it off.
_MOTION = """
:root{color-scheme:dark}
body{margin:0;background:#060607}
@keyframes oRise{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}
@keyframes oFade{from{opacity:0}to{opacity:1}}
@keyframes oFlow{from{background-position:0% 50%}to{background-position:200% 50%}}
@keyframes oPop{0%{opacity:0;transform:scale(.86)}
70%{transform:scale(1.04)}100%{opacity:1;transform:none}}
@keyframes oGlow{0%,100%{box-shadow:0 0 0 rgba(255,107,0,0)}
50%{box-shadow:0 0 24px rgba(255,107,0,.55)}}
@keyframes oDigits{from{opacity:0;letter-spacing:2px}to{opacity:1;letter-spacing:12px}}
.o-card{animation:oRise .7s cubic-bezier(.2,.7,.2,1) both}
.o-bar{background-size:200% 100%!important;animation:oFlow 3.2s linear infinite}
.o-eyebrow{animation:oFade .6s .2s ease-out both}
.o-stat{animation:oPop .55s ease-out both}
.o-stat0{animation-delay:.35s}.o-stat1{animation-delay:.5s}.o-stat2{animation-delay:.65s}
.o-btn{animation:oGlow 2.4s ease-in-out 1s infinite}
.o-code{animation:oDigits .9s .3s ease-out both}
@media (max-width:600px){.pad{padding:28px 22px!important}}
@media (prefers-reduced-motion:reduce){
.o-card,.o-bar,.o-eyebrow,.o-stat,.o-btn,.o-code{animation:none!important}}
"""


def _asset(name: str) -> str:
    """Email images live on the AakaarIO site (UI-Server/public/email/)."""
    return f"{get_settings().aakaario_app_url.rstrip('/')}/email/{name}"


def _when(at: datetime, timezone: str | None = None) -> str:
    """In the reader's zone with its abbreviation, plus UTC: "... 09:30 EST (14:30 UTC)"."""
    at = at.astimezone(UTC)
    tz = zone(timezone)
    local = at.astimezone(tz)
    return f"{local:%d %b %Y, %H:%M} {abbreviation(at, tz)} ({at:%H:%M} UTC)"


# ── building blocks ───────────────────────────────────────────────────────


def _eyebrow(text: str) -> str:
    style = (
        f"margin:0 0 10px;font:700 11px/1 {FONT};letter-spacing:2.2px;"
        f"text-transform:uppercase;color:{ORANGE}"
    )
    return f'<p class="o-eyebrow" style="{style}">{escape(text)}</p>'


def _p(text: str, *, small: bool = False) -> str:
    size, color = ("13px", MUTED) if small else ("15px", TEXT)
    style = f"margin:14px 0 0;font:{size}/1.65 {FONT};color:{color}"
    return f'<p style="{style}">{text}</p>'


def _button(label: str, url: str) -> str:
    link = (
        "display:inline-block;padding:14px 30px;"
        f"font:700 15px/1 {FONT};color:{ON_ORANGE};text-decoration:none;border-radius:999px"
    )
    return (
        '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0 6px">'
        f'<tr><td class="o-btn" bgcolor="{ORANGE}" style="border-radius:999px;background:{ORANGE};'
        f'background-image:linear-gradient(90deg,{ORANGE},#FF8A2B)">'
        f'<a href="{escape(url, quote=True)}" style="{link}">{escape(label)} &rarr;</a>'
        "</td></tr></table>"
    )


def _code_box(code: str) -> str:
    style = (
        f"margin:24px 0 8px;padding:22px 0;border:1px solid #5C2A07;border-radius:16px;"
        f"background:{WELL};text-align:center;font:800 36px/1 {MONO};"
        f"letter-spacing:12px;color:{ORANGE}"
    )
    return f'<div class="o-code" style="{style}">{escape(code)}</div>'


# Facts whose value is a web address show as a short link instead of the address.
LINK_LABEL = {"Map": "View on map", "Join": "Join the meeting"}


def _fact_value(k: str, v: str) -> str:
    if v.startswith("https://") and " " not in v:
        label = LINK_LABEL.get(k, "Open link")
        return (
            f'<a href="{escape(v, quote=True)}" style="color:{ORANGE};text-decoration:none">'
            f"{escape(label)} &rarr;</a>"
        )
    return escape(v)


def _facts(rows: list[tuple[str, str]]) -> str:
    key = f"padding:11px 0;color:{MUTED};width:40%;vertical-align:top;border-top:1px solid {LINE}"
    value = f"padding:11px 0;color:{HEAD};font-weight:600;border-top:1px solid {LINE}"
    cells = "".join(
        f'<tr><td style="{key}">{escape(k)}</td><td style="{value}">{_fact_value(k, v)}</td></tr>'
        for k, v in rows
    )
    table = f"margin:22px 0 4px;border-bottom:1px solid {LINE};font:14px/1.4 {FONT}"
    return f'<table role="presentation" width="100%" style="{table}">{cells}</table>'


def _stats(items: list[tuple[str, int]]) -> str:
    cell = (
        f"padding:16px 8px;background:{WELL};border:1px solid {LINE};border-radius:14px;"
        "text-align:center;vertical-align:top"
    )
    number = f"display:block;font:800 28px/1 {FONT};color:{ORANGE}"
    label = f"display:block;margin-top:8px;font:12px/1.3 {FONT};color:{MUTED}"
    gap = '<td width="10" style="font-size:0;line-height:0">&nbsp;</td>'
    tds = gap.join(
        f'<td class="o-stat o-stat{i}" width="33%" bgcolor="{WELL}" style="{cell}">'
        f'<span style="{number}">{value:,}</span><span style="{label}">{escape(name)}</span></td>'
        for i, (name, value) in enumerate(items)
    )
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
        f'style="margin:22px 0 4px"><tr>{tds}</tr></table>'
    )


def _divider() -> str:
    return f'<div style="height:1px;background:{LINE};margin:28px 0 4px;font-size:0">&nbsp;</div>'


def _layout(*, preheader: str, title: str, body: str, footer: str, eyebrow: str = "") -> str:
    grid = 'role="presentation" width="100%" cellpadding="0" cellspacing="0"'
    wordmark = f"font:800 22px/1 {FONT};letter-spacing:4px;color:{HEAD}"
    by = f"font:500 12px/1 {FONT};letter-spacing:0.3px;color:{FAINT};white-space:nowrap"
    card = (
        f"background:{CARD};border:1px solid {LINE};border-radius:22px;"
        f"padding:0;font-family:{FONT};overflow:hidden"
    )
    glow = (
        f"height:4px;background:{ORANGE};"
        f"background-image:linear-gradient(90deg,{ORANGE},{ORANGE_SOFT},{ORANGE});font-size:0"
    )
    h1 = f"margin:0;font:800 26px/1.25 {FONT};letter-spacing:-0.3px;color:{HEAD}"
    foot = f"padding:24px 12px 0;font:12px/1.7 {FONT};color:{FAINT};text-align:center"
    hidden = "display:none;max-height:0;overflow:hidden;opacity:0;color:transparent"
    orion_logo = escape(_asset("orion-logo-animated.gif"), quote=True)
    aakaario_mark = escape(_asset("aakaario-mark.png"), quote=True)
    # Shown as text when a mail app blocks images.
    logo_img = f"display:block;border:0;outline:none;{wordmark}"
    # The mark is the brand's "A": it stands in for the first letter of AakaarIO.
    mark_img = (
        "display:inline-block;border:0;vertical-align:-3px;margin-right:1px;"
        f"font:800 16px/1 {FONT};color:{ORANGE}"
    )
    brand_word = f"font:800 16px/1 {FONT};letter-spacing:0.2px;color:{HEAD};white-space:nowrap"
    mark_foot = "display:inline-block;border:0;margin:0 0 10px;opacity:0.9"
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark">
<title>{escape(title)}</title>
<style>{_MOTION}</style></head>
<body bgcolor="{PAGE}" style="margin:0;padding:0;background:{PAGE}">
<div style="{hidden}">{escape(preheader)}</div>
<table {grid} bgcolor="{PAGE}" style="background:{PAGE}"><tr>
<td align="center" style="padding:36px 12px 40px">
<table {grid} style="max-width:580px">
<tr><td style="padding:0 6px 22px">
<table {grid}><tr>
<td align="left" valign="middle">
<img src="{orion_logo}" width="160" height="68" alt="ORION" style="{logo_img}"></td>
<td align="right" valign="middle" style="{by}">Powered by&nbsp;&nbsp;<span
style="{brand_word}"><img src="{aakaario_mark}" width="19" height="19" alt="A"
style="{mark_img}">akaarIO</span></td>
</tr></table></td></tr>
<tr><td class="o-card" bgcolor="{CARD}" style="{card}">
<div class="o-bar" style="{glow}">&nbsp;</div>
<div class="pad" style="padding:38px 40px 36px">
{_eyebrow(eyebrow) if eyebrow else ""}<h1 style="{h1}">{escape(title)}</h1>
{body}
</div></td></tr>
<tr><td style="{foot}">
<img src="{aakaario_mark}" width="28" height="28" alt="" style="{mark_foot}"><br>
{footer}<br>
<span style="color:#52525B">ORION by AakaarIO &middot; Ask more from your CRM &middot;
This is an automated message; replies aren't read.</span></td></tr>
</table></td></tr></table></body></html>"""


def _link_fallback(url: str) -> str:
    return _p(
        "Button not working? Copy this link into your browser:<br>"
        f'<a href="{escape(url, quote=True)}" style="color:{ORANGE};word-break:break-all">'
        f"{escape(url)}</a>",
        small=True,
    )


# ── the emails ────────────────────────────────────────────────────────────


def invitation(
    *,
    workspace: str,
    inviter: str,
    role: str,
    email: str,
    url: str,
    expires_at: datetime,
    timezone: str | None = None,
) -> Email:
    subject = f"{inviter} invited you to {workspace} on ORION"
    html = _layout(
        preheader=f"Join {workspace} on ORION as {role}.",
        eyebrow="You're invited",
        title=f"Join {workspace} on ORION",
        body=(
            _p(
                f"<strong style='color:{HEAD}'>{escape(inviter)}</strong> invited you to work in "
                f"<strong style='color:{HEAD}'>{escape(workspace)}</strong> on ORION, the CRM "
                "where your deals, tasks and team move together."
            )
            + _facts(
                [
                    ("Your email", email),
                    ("Your level", role),
                    ("Expires", _when(expires_at, timezone)),
                ]
            )
            + _button("Accept invitation", url)
            + _p(
                "You'll choose your password, then confirm it with a code we email you. "
                "No AakaarIO account needed.",
                small=True,
            )
            + _link_fallback(url)
        ),
        footer=f"Sent to {escape(email)} because {escape(inviter)} invited this address. "
        "Not expecting it? You can ignore this email.",
    )
    text = f"""{inviter} invited you to {workspace} on ORION.

Your email: {email}
Your level: {role}
Expires: {_when(expires_at, timezone)}

Accept the invitation:
{url}

You'll choose your password, then confirm it with a code we email you.
Not expecting this? Ignore this email.

ORION by AakaarIO
"""
    return Email(subject, text, html)


def code(*, code: str, minutes: int, purpose: str, workspace: str | None = None) -> Email:
    if purpose == "email":
        return _email_change_code(code=code, minutes=minutes)
    if purpose == "reset":
        subject = "Reset your ORION password"
        lead = f"Enter this code in ORION to reset your password. It expires in {minutes} minutes."
        warning = "Never share this code. If you didn't request a reset, ignore this email."
        html = _layout(
            preheader=lead,
            eyebrow="Account recovery",
            title=subject,
            body=_p(lead) + _code_box(code) + _p(warning, small=True),
            footer="Your password stays the same until you finish the reset.",
        )
        return Email(subject, f"{lead}\n\n    {code}\n\n{warning}", html)
    joining = purpose == "invite"
    subject = f"{code} is your ORION {'confirmation' if joining else 'sign-in'} code"
    lead = (
        "Enter this code to confirm your email and join "
        f"<strong style='color:{HEAD}'>{escape(workspace or '')}</strong>."
        if joining
        else "Enter this code on the ORION sign-in page to finish signing in."
    )
    html = _layout(
        preheader=f"Your code is {code}. It expires in {minutes} minutes.",
        eyebrow="Confirm your email" if joining else "Verification",
        title="Your confirmation code" if joining else "Your sign-in code",
        body=(
            _p(lead)
            + _code_box(code)
            + _p(f"It expires in {minutes} minutes and works once.", small=True)
            + _p(
                f"<strong style='color:{TEXT}'>Never share this code.</strong> Nobody from ORION "
                "or AakaarIO will ever ask for it.",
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


def _email_change_code(*, code: str, minutes: int) -> Email:
    subject = f"{code} confirms your new ORION email"
    html = _layout(
        preheader=f"Your code is {code}. It expires in {minutes} minutes.",
        eyebrow="Confirm your new email",
        title="Confirm this address",
        body=(
            _p("Enter this code in ORION to make this your sign-in email.")
            + _code_box(code)
            + _p(f"It expires in {minutes} minutes and works once.", small=True)
            + _p(
                "Didn't ask for this? Ignore this email: nothing changes without the code.",
                small=True,
            )
        ),
        footer="You received this because someone asked to use this address on ORION.",
    )
    text = f"""Your code to confirm your new ORION email is:

    {code}

Enter it in ORION to make this your sign-in email.
It expires in {minutes} minutes and works once.
Didn't ask for this? Ignore this email: nothing changes without the code.
"""
    return Email(subject, text, html)


def email_changed(
    *, name: str, old: str, new: str, at: datetime, url: str, timezone: str | None = None
) -> Email:
    """Sent to the OLD address, so a stranger can't quietly take the account."""
    subject = "Your ORION sign-in email was changed"
    html = _layout(
        preheader=f"Your ORION email is now {new}.",
        eyebrow="Account change",
        title="Your sign-in email was changed",
        body=(
            _p(f"Hi {escape(name)}, the email on your ORION account was just changed.")
            + _facts([("Old email", old), ("New email", new), ("When", _when(at, timezone))])
            + _p(
                f"<strong style='color:{TEXT}'>Not you?</strong> Contact your workspace admin "
                "right away so they can lock the account.",
                small=True,
            )
            + _button("Open ORION", url)
        ),
        footer=f"Sent to {escape(old)}, the address this account used until now.",
    )
    text = f"""Hi {name},

The email on your ORION account was just changed.

Old email: {old}
New email: {new}
When: {_when(at, timezone)}

Not you? Contact your workspace admin right away so they can lock the account.
"""
    return Email(subject, text, html)


def password_changed(
    *, name: str, email: str, at: datetime, ip: str, device: str, url: str
) -> Email:
    """Sent after a password is changed or set, so a stranger can't do it quietly."""
    subject = "Your ORION password was changed"
    html = _layout(
        preheader="Your ORION password was just changed.",
        eyebrow="Account change",
        title="Your password was changed",
        body=(
            _p(
                f"Hi {escape(name)}, the password on your ORION account was just changed. "
                "Every other device was signed out."
            )
            + _facts([("When", _when(at)), ("Device", device), ("Network", ip)])
            + _p(
                f"<strong style='color:{TEXT}'>Not you?</strong> Contact your workspace admin "
                "right away so they can lock the account.",
                small=True,
            )
            + _button("Open ORION", url)
        ),
        footer=f"Sent to {escape(email)}.",
    )
    text = f"""Hi {name},

The password on your ORION account was just changed. Every other device was signed out.

When: {_when(at)}
Device: {device}
Network: {ip}

Not you? Contact your workspace admin right away so they can lock the account.
"""
    return Email(subject, text, html)


def welcome(*, name: str, workspace: str, role: str, url: str, email: str, password: str) -> Email:
    subject = f"Welcome to {workspace} on ORION"
    html = _layout(
        preheader=f"Your ORION account in {workspace} is ready.",
        eyebrow="Welcome to the revolution",
        title=f"Welcome to {workspace}, {name}",
        body=(
            _p("Your ORION account is ready. Here's everything you need to get in.")
            + _facts([("Email", email), ("Starting password", password), ("Level", role)])
            + _button("Sign in to ORION", url)
            + _p(
                "Enter your email and password, press "
                f"<strong style='color:{TEXT}'>Verify</strong>, then type the 6-digit code "
                "we email you. The first time, ORION asks you to choose your own password.",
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
    subject = f"Welcome to the revolution: you've joined {workspace}"
    html = _layout(
        preheader=f"You're in. Welcome to {workspace} on ORION.",
        eyebrow="Welcome to the revolution",
        title=f"You're in, {name}.",
        body=(
            _p(
                f"Welcome to <strong style='color:{HEAD}'>{escape(workspace)}</strong>. Your "
                "deals, tasks, team and AI assistant now live in one place."
            )
            + _facts([("Workspace", workspace), ("Your level", role)])
            + _button("Open ORION", url)
            + _p(
                "Next time, sign in with your email and password, then the 6-digit code we "
                "email you.",
                small=True,
            )
        ),
        footer="You received this because you joined a workspace on ORION.",
    )
    text = f"""Welcome to the revolution, {name}.

You've joined {workspace} on ORION as {role}.
Open ORION: {url}

Next time, sign in with your email and password, then the 6-digit code we email you.
"""
    return Email(subject, text, html)


def farewell(
    *, name: str, workspace: str, closed_at: datetime, timezone: str | None = None
) -> Email:
    """Sent once, when an admin removes someone from the company for good."""
    first = name.split()[0] if name.strip() else "there"
    where = f"<strong style='color:{HEAD}'>{escape(workspace)}</strong>"
    subject = f"Thank you, and all the best from {workspace}"
    html = _layout(
        preheader=f"Your time with {workspace} on ORION has ended. Thank you for all of it.",
        eyebrow="Thank you",
        title=f"Goodbye for now, {first}.",
        body=(
            _p(
                f"Your time with {where} on ORION has come to an end, and we didn't want "
                "you to leave without a proper goodbye."
            )
            + _p(
                "Thank you for the work you put in, the problems you solved and the people "
                "you helped along the way. What you built here stays part of the team's "
                "story, and it mattered."
            )
            + _facts([("Workspace", workspace), ("Account closed", _when(closed_at, timezone))])
            + _p(
                "Your ORION account for this workspace is now closed and you have been "
                "signed out everywhere. There is nothing you need to do."
            )
            + _p(
                "We're sad to see you go. Wherever you're headed next, we hope it brings "
                "work you're proud of, people who bring out your best, and every success "
                "you're aiming for. Go do great things."
            )
            + _p(
                f"If you think this happened by mistake, please get in touch with an admin "
                f"at {escape(workspace)}.",
                small=True,
            )
        ),
        footer="You received this because your account in a workspace on ORION was closed.",
    )
    text = f"""Goodbye for now, {first}.

Your time with {workspace} on ORION has come to an end, and we didn't want you to
leave without a proper goodbye.

Thank you for the work you put in, the problems you solved and the people you
helped along the way. What you built here stays part of the team's story, and
it mattered.

Workspace: {workspace}
Account closed: {_when(closed_at, timezone)}

Your ORION account for this workspace is now closed and you have been signed out
everywhere. There is nothing you need to do.

We're sad to see you go. Wherever you're headed next, we hope it brings work
you're proud of, people who bring out your best, and every success you're aiming
for. Go do great things.

If you think this happened by mistake, please get in touch with an admin at
{workspace}.
"""
    return Email(subject, text, html)


# A different opening every sign-in: (eyebrow, headline, line). {first} is filled in.
GREETINGS: tuple[tuple[str, str, str], ...] = (
    (
        "You're in",
        "Welcome to the revolution, {first}.",
        "Every deal, task and teammate, one sign-in away. Let's make it count.",
    ),
    (
        "You're back",
        "Back in command, {first}.",
        "Your pipeline kept moving while you were away. Here's where things stand.",
    ),
    (
        "Let's build momentum",
        "You're in, {first}. Let's build momentum.",
        "Small wins today become big numbers this quarter.",
    ),
    (
        "Ready when you are",
        "The future of your pipeline starts now.",
        "Nova, your tasks and your team are ready. What will you move forward today?",
    ),
    (
        "Welcome back",
        "Let's make today legendary, {first}.",
        "Great teams don't wait for momentum. They create it.",
    ),
    (
        "Signed in",
        "Good to see you, {first}.",
        "Everything you need to close, follow up and lead is right where you left it.",
    ),
)


def signin_alert(
    *,
    name: str,
    workspace: str,
    at: datetime,
    ip: str,
    device: str,
    method: str,
    url: str,
    glance: Glance | None = None,
    greeting: int | None = None,
    timezone: str | None = None,
) -> Email:
    """Welcome-back email after a sign-in: a fresh greeting, the day at a
    glance, and the sign-in details so the person can spot a stranger."""
    first = (name.split() or [name])[0] if "@" not in name else name.split("@")[0]
    index = secrets.randbelow(len(GREETINGS)) if greeting is None else greeting
    pick = GREETINGS[index % len(GREETINGS)]
    eyebrow, headline, line = (part.replace("{first}", first) for part in pick)
    subject = headline if len(headline) <= 70 else f"Welcome back to ORION, {first}"
    g = glance or Glance()
    body = (
        _p(escape(line))
        + (
            ""
            if glance is None
            else _stats(
                [
                    ("Due today", g.due_today),
                    ("Overdue", g.overdue),
                    ("New leads this week", g.new_leads),
                ]
            )
        )
        + _button(f"Open {workspace}", url)
        + _divider()
        + _p(f"<strong style='color:{TEXT}'>Sign-in details</strong>", small=True)
        + _facts(
            [
                ("Workspace", workspace),
                ("When", _when(at, timezone)),
                ("Device", device),
                ("IP address", ip),
                ("Signed in with", method),
            ]
        )
        + _p(
            f"<strong style='color:{TEXT}'>Not you?</strong> Change your password now: that "
            "also signs out every other session. Then tell your workspace admin.",
            small=True,
        )
    )
    html = _layout(
        preheader=f"{line} Signed in to {workspace} at {_when(at, timezone)}.",
        eyebrow=eyebrow,
        title=headline,
        body=body,
        footer="We send this each time you sign in, so you always know when your account is used.",
    )
    numbers = (
        ""
        if glance is None
        else f"""Your day at a glance
  Due today: {g.due_today}
  Overdue: {g.overdue}
  New leads this week: {g.new_leads}

"""
    )
    text = f"""{headline}

{line}

{numbers}Open {workspace}: {url}

Sign-in details
  Workspace: {workspace}
  When: {_when(at, timezone)}
  Device: {device}
  IP address: {ip}
  Signed in with: {method}

Not you? Change your password now (that signs out every other session),
then tell your workspace admin.

ORION by AakaarIO
"""
    return Email(subject, text, html)


def activity(
    *,
    name: str,
    eyebrow: str,
    title: str,
    body: str,
    facts: list[tuple[str, str]],
    url: str,
    workspace: str,
    reason: str,
    settings_url: str,
) -> Email:
    """One template for every notification: tasks, leave, meetings, attendance."""
    first = (name.split() or [name])[0]
    html = _layout(
        preheader=body or title,
        eyebrow=eyebrow,
        title=title,
        body=(
            _p(f"Hi {escape(first)},")
            + (_p(escape(body)) if body else "")
            + (_facts(facts) if facts else "")
            + _button("Open in ORION", url)
        ),
        footer=(
            f"Sent to you in {escape(workspace)} for {escape(reason)}. "
            f'<a href="{escape(settings_url, quote=True)}" style="color:{MUTED}">'
            "Choose which emails you get</a>."
        ),
    )
    lines = "\n".join(f"{k}: {v}" for k, v in facts)
    text = f"""Hi {first},

{title}
{body}

{lines}

Open in ORION: {url}

Sent to you in {workspace} for {reason}.
Choose which emails you get: {settings_url}
"""
    return Email(f"{title} · ORION", "\n".join(x.rstrip() for x in text.splitlines()) + "\n", html)


__all__ = [
    "GREETINGS",
    "Email",
    "Glance",
    "activity",
    "code",
    "email_changed",
    "farewell",
    "invitation",
    "joined",
    "signin_alert",
    "welcome",
]
