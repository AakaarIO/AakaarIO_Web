"""Account emails sent around sign-in: invitations, welcome, new-sign-in alerts.

Links in emails point only at addresses this deployment owns: the browser
says where ORION is open (its origin plus base path), and that is accepted
only when its host is one of ours, so nobody can make ORION email a link to
their own site.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import re
from datetime import UTC, datetime
from urllib.parse import urlsplit

from shared.auth_rbac.rate_limit import shared_limiter
from shared.config.settings import get_settings
from shared.notifications import templates
from shared.notifications.email import email_ready, send

log = logging.getLogger("orion.mail")

ALERT_EVERY_SECONDS = 12 * 3600


def _own_hosts() -> list[str]:
    s = get_settings()
    hosts = []
    for url in [s.aakaario_app_url, *s.cors_origins]:
        host = (urlsplit(url).hostname or "").lower()
        if host:
            hosts.append(host.removeprefix("www."))
    return hosts


def app_base(requested: str | None) -> str:
    """Where ORION's web app lives, for links in emails. `requested` comes
    from the browser (origin + base path) and is used only if it is ours."""
    s = get_settings()
    fallback = s.aakaario_app_url.rstrip("/") + "/crm"
    if not requested:
        return fallback
    parts = urlsplit(requested.strip())
    host = (parts.hostname or "").lower()
    local = host in ("localhost", "127.0.0.1")
    if parts.scheme not in ("https", "http") or (parts.scheme == "http" and not local):
        return fallback
    if parts.username or parts.password or parts.query or parts.fragment:
        return fallback
    bare = host.removeprefix("www.")
    if not any(bare == own or bare.endswith("." + own) for own in _own_hosts()):
        return fallback
    path = parts.path.rstrip("/")
    if path and not re.fullmatch(r"(/[A-Za-z0-9_-]+){1,3}", path):
        return fallback
    port = f":{parts.port}" if parts.port else ""
    return f"{parts.scheme}://{host}{port}{path}"


def device_of(user_agent: str | None) -> str:
    """'Chrome on Windows' from a User-Agent header, or 'Unknown device'."""
    ua = user_agent or ""
    browser = next(
        (
            name
            for name, pattern in (
                ("Edge", r"Edg/"),
                ("Opera", r"OPR/"),
                ("Chrome", r"Chrome/"),
                ("Firefox", r"Firefox/"),
                ("Safari", r"Safari/"),
            )
            if re.search(pattern, ua)
        ),
        None,
    )
    system = next(
        (
            name
            for name, pattern in (
                ("Android", r"Android"),
                ("iPhone", r"iPhone"),
                ("iPad", r"iPad"),
                ("Windows", r"Windows"),
                ("macOS", r"Mac OS X|Macintosh"),
                ("Linux", r"Linux"),
            )
            if re.search(pattern, ua)
        ),
        None,
    )
    if browser and system:
        return f"{browser} on {system}"
    return browser or system or "Unknown device"


async def _deliver(to: str, message: templates.Email) -> bool:
    if not email_ready():
        log.info("email not set up; skipped %r to %s", message.subject, to)
        return False
    try:
        await asyncio.to_thread(send, to, message)
        return True
    except Exception as exc:  # an email never breaks the action that caused it
        log.warning("email %r failed: %s", message.subject, type(exc).__name__)
        return False


async def send_signin_alert(
    *,
    to: str,
    user_id: str,
    name: str,
    workspace: str,
    ip: str,
    user_agent: str | None,
    method: str,
    base: str,
    glance: templates.Glance | None = None,
    every_time: bool = True,
    timezone: str | None = None,
) -> None:
    """The welcome-back email after a sign-in, with a fresh greeting, the day
    at a glance and the sign-in details. Deliberate sign-ins (password + code)
    get it every time; frequent hand-offs (every_time=False) at most once per
    device and network every 12 hours."""
    device = device_of(user_agent)
    if not every_time:
        key = hashlib.sha256(f"{user_id}|{ip}|{device}".encode()).hexdigest()
        if not await shared_limiter().once(f"signin-alert:{key}", ttl_seconds=ALERT_EVERY_SECONDS):
            return
    await _deliver(
        to,
        templates.signin_alert(
            name=name,
            workspace=workspace,
            at=datetime.now(UTC),
            ip=ip,
            device=device,
            method=method,
            url=base,
            glance=glance,
            timezone=timezone,
        ),
    )


async def send_email_changed(
    *, old: str, new: str, name: str, base: str, timezone: str | None = None
) -> None:
    await _deliver(
        old,
        templates.email_changed(
            name=name, old=old, new=new, at=datetime.now(UTC), url=base, timezone=timezone
        ),
    )


async def send_password_changed(
    *, to: str, name: str, ip: str, user_agent: str | None, base: str
) -> None:
    await _deliver(
        to,
        templates.password_changed(
            name=name, email=to, at=datetime.now(UTC), ip=ip, device=device_of(user_agent), url=base
        ),
    )


async def send_joined(*, to: str, name: str, workspace: str, role: str, base: str) -> None:
    await _deliver(to, templates.joined(name=name, workspace=workspace, role=role, url=base))


async def send_farewell(
    *, to: str, name: str, workspace: str, closed_at: datetime, timezone: str | None = None
) -> bool:
    return await _deliver(
        to,
        templates.farewell(name=name, workspace=workspace, closed_at=closed_at, timezone=timezone),
    )


async def send_invitation(
    *,
    to: str,
    workspace: str,
    inviter: str,
    role: str,
    url: str,
    expires_at: datetime,
    timezone: str | None = None,
) -> bool:
    return await _deliver(
        to,
        templates.invitation(
            workspace=workspace,
            inviter=inviter,
            role=role,
            email=to,
            url=url,
            expires_at=expires_at,
            timezone=timezone,
        ),
    )


__all__ = [
    "app_base",
    "device_of",
    "send_email_changed",
    "send_farewell",
    "send_invitation",
    "send_joined",
    "send_signin_alert",
]
