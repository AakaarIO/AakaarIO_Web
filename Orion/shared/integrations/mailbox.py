"""A mailbox over IMAP (reading) and SMTP (sending). Used by the company inbox.

Works with any provider that offers both: Gmail and Google Workspace (with an
app password), Outlook and Microsoft 365, Zoho, and most hosts.

- Reading never changes the mailbox: INBOX is opened read-only and messages
  are fetched with BODY.PEEK, so nothing is marked as read, moved or deleted.
- Only encrypted connections: IMAP over TLS, SMTP over TLS (465) or STARTTLS.
- The server's address is checked first (shared/net/egress.py), so a mailbox
  can't be pointed at something inside ORION's own network.

Everything here blocks; callers run it in a thread.
"""

from __future__ import annotations

import contextlib
import imaplib
import re
import smtplib
import ssl
from dataclasses import dataclass, field
from datetime import UTC, datetime
from email import message_from_bytes, policy
from email.message import EmailMessage
from email.utils import formataddr, getaddresses, make_msgid, parsedate_to_datetime
from html import unescape

from shared.net.egress import EgressError, resolve_public

TIMEOUT = 25
FIRST_TIME = 30  # how many recent messages a newly connected mailbox brings in
MAX_BYTES = 300_000  # of one message, as fetched
MAX_BODY = 20_000  # characters kept


class MailboxError(Exception):
    """Why the mailbox couldn't be used, in words for the person. `again`:
    worth trying later (the server was busy or unreachable)."""

    def __init__(self, message: str, *, again: bool = False) -> None:
        super().__init__(message)
        self.again = again


@dataclass(frozen=True, slots=True)
class Server:
    imap_host: str
    imap_port: int
    smtp_host: str
    smtp_port: int
    username: str
    password: str = field(repr=False)


@dataclass(frozen=True, slots=True)
class Incoming:
    uid: int
    message_id: str
    from_email: str
    from_name: str
    to: str
    subject: str
    body: str
    received_at: datetime
    references: str
    #: Sent by a mailing system (newsletter, notification), by its own headers.
    bulk: bool


def _checked(host: str, port: int) -> None:
    if not 1 <= port <= 65535:
        raise MailboxError("That port number isn't valid")
    try:
        resolve_public(host, port)
    except EgressError as exc:
        raise MailboxError(f"{host} can't be used as a mail server: {exc}") from exc


def _imap(s: Server) -> imaplib.IMAP4_SSL:
    _checked(s.imap_host, s.imap_port)
    try:
        box = imaplib.IMAP4_SSL(
            s.imap_host, s.imap_port, ssl_context=ssl.create_default_context(), timeout=TIMEOUT
        )
    except (OSError, ssl.SSLError) as exc:
        raise MailboxError(
            f"Couldn't reach {s.imap_host} on port {s.imap_port} for reading mail", again=True
        ) from exc
    try:
        box.login(s.username, s.password)
    except imaplib.IMAP4.error as exc:
        _quietly(box.logout)
        raise MailboxError(
            "The mail server refused the sign-in. Check the address and the app password"
        ) from exc
    return box


def _smtp(s: Server) -> smtplib.SMTP:
    _checked(s.smtp_host, s.smtp_port)
    context = ssl.create_default_context()
    try:
        if s.smtp_port == 465:
            out: smtplib.SMTP = smtplib.SMTP_SSL(
                s.smtp_host, s.smtp_port, context=context, timeout=TIMEOUT
            )
        else:
            out = smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=TIMEOUT)
            out.starttls(context=context)
    except (OSError, ssl.SSLError, smtplib.SMTPException) as exc:
        raise MailboxError(
            f"Couldn't reach {s.smtp_host} on port {s.smtp_port} for sending mail", again=True
        ) from exc
    try:
        out.login(s.username, s.password)
    except smtplib.SMTPException as exc:
        _quietly(out.quit)
        raise MailboxError("The mail server refused the sign-in for sending") from exc
    return out


def _quietly(close: object) -> None:
    with contextlib.suppress(Exception):  # closing a broken connection may itself fail
        close()  # type: ignore[operator]


def check(s: Server) -> None:
    """Sign in for reading and for sending, and change nothing."""
    box = _imap(s)
    try:
        status, _ = box.select("INBOX", readonly=True)
        if status != "OK":
            raise MailboxError("The mailbox has no Inbox ORION can open")
    finally:
        _quietly(box.logout)
    _quietly(_smtp(s).quit)


_TAGS = re.compile(r"<(script|style)\b.*?</\1>|<[^>]+>", re.S | re.I)


def _text(msg: EmailMessage) -> str:
    part = msg.get_body(preferencelist=("plain", "html"))
    if part is None:
        return ""
    try:
        text = part.get_content()
    except (LookupError, UnicodeError, ValueError):
        return ""
    if not isinstance(text, str):
        return ""
    if part.get_content_type() == "text/html":
        text = unescape(_TAGS.sub(" ", text))
    lines = [" ".join(line.split()) for line in text.replace("\r", "").split("\n")]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()[:MAX_BODY]


def _parse(uid: int, raw: bytes) -> Incoming | None:
    try:
        msg = message_from_bytes(raw, policy=policy.default)
    except Exception:  # a message no parser can read is skipped, not fatal
        return None
    senders = getaddresses([str(msg.get("From", ""))])
    name, address = senders[0] if senders else ("", "")
    try:
        at = parsedate_to_datetime(str(msg.get("Date", "")))
        at = at.replace(tzinfo=UTC) if at.tzinfo is None else at.astimezone(UTC)
    except (TypeError, ValueError):
        at = datetime.now(UTC)
    precedence = str(msg.get("Precedence", "")).strip().lower()
    auto = str(msg.get("Auto-Submitted", "no")).strip().lower()
    bulk = bool(msg.get("List-Unsubscribe")) or precedence in ("bulk", "list", "junk") or auto != "no"
    return Incoming(
        uid=uid,
        message_id=str(msg.get("Message-ID", "")).strip()[:400],
        from_email=address.strip().lower()[:320],
        from_name=" ".join(name.split())[:200],
        to=", ".join(a for _, a in getaddresses([str(msg.get("To", ""))]) if a)[:1000],
        subject=" ".join(str(msg.get("Subject", "")).split())[:300],
        body=_text(msg),  # type: ignore[arg-type]
        received_at=at,
        references=" ".join(str(msg.get("References", "")).split())[:2000],
        bulk=bulk,
    )


def fetch(s: Server, after_uid: int, validity: int | None, limit: int = 50) -> tuple[list[Incoming], int]:
    """Messages newer than `after_uid`, oldest first, and the mailbox's UID
    validity. A mailbox seen for the first time (or one the server renumbered)
    brings in only its most recent messages, not its whole history."""
    box = _imap(s)
    try:
        status, _ = box.select("INBOX", readonly=True)
        if status != "OK":
            raise MailboxError("The mailbox has no Inbox ORION can open")
        _, found = box.response("UIDVALIDITY")
        now_valid = int(found[0]) if found and found[0] else 0
        fresh = after_uid <= 0 or (validity is not None and validity != now_valid)
        status, data = box.uid("search", None, "ALL" if fresh else f"UID {after_uid + 1}:*")  # type: ignore[arg-type]
        if status != "OK":
            raise MailboxError("The mail server couldn't list the Inbox", again=True)
        uids = sorted(int(x) for x in (data[0] or b"").split())
        uids = uids[-FIRST_TIME:] if fresh else [u for u in uids if u > after_uid][:limit]
        out: list[Incoming] = []
        for uid in uids:
            status, parts = box.uid("fetch", str(uid), f"(BODY.PEEK[]<0.{MAX_BYTES}>)")
            if status != "OK" or not parts or not isinstance(parts[0], tuple):
                continue
            got = _parse(uid, parts[0][1])
            if got is not None:
                out.append(got)
        return out, now_valid
    except (imaplib.IMAP4.error, OSError) as exc:
        raise MailboxError("The mail server stopped answering", again=True) from exc
    finally:
        _quietly(box.logout)


def send(
    s: Server, *, from_address: str, from_name: str, to: str, subject: str, body: str,
    in_reply_to: str = "", references: str = "",
) -> str:  # fmt: skip
    """Send one message from the mailbox. Returns its Message-ID."""
    msg = EmailMessage()
    msg["From"] = formataddr((from_name, from_address)) if from_name else from_address
    msg["To"] = to
    msg["Subject"] = subject
    msg["Message-ID"] = make_msgid(domain=from_address.rpartition("@")[2] or None)
    if in_reply_to:
        msg["In-Reply-To"] = in_reply_to
        msg["References"] = f"{references} {in_reply_to}".strip()
    msg.set_content(body)
    out = _smtp(s)
    try:
        out.send_message(msg)
    except smtplib.SMTPRecipientsRefused as exc:
        raise MailboxError(f"The mail server refused {to}") from exc
    except (smtplib.SMTPException, OSError) as exc:
        raise MailboxError("The mail server didn't accept the message", again=True) from exc
    finally:
        _quietly(out.quit)
    return str(msg["Message-ID"])


__all__ = ["Incoming", "MailboxError", "Server", "check", "fetch", "send"]
