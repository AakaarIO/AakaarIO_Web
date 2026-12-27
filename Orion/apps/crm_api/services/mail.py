"""The company inbox: reading new mail, sorting out spam and dummy messages,
and replies that wait for a person.

Reading never touches the mailbox (shared/integrations/mailbox.py). What ORION
decides about an email (spam, dummy) is its own note and can be undone. A reply
is a draft until a person presses Send: nothing here sends mail by itself.
"""

from __future__ import annotations

import asyncio
import logging
import re
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.mail import Mailbox, MailMessage, MailReply
from shared.db import session as db_session
from shared.integrations import mailbox as mb
from shared.security.vault import CredentialVault, EncryptedSecret

log = logging.getLogger("orion.mail")
EVERY = timedelta(minutes=2)  # how often a mailbox is read

# ── spam and dummy mail, by plain rules ───────────────────────────────────
# Deliberately cautious: a real email wrongly hidden costs more than a spam
# one left in view. Anything not clearly one or the other stays in the inbox,
# and an automation (or a person) can decide more.
_THROWAWAY = (
    "mailinator.com", "yopmail.com", "guerrillamail.com", "10minutemail.com", "tempmail.com",
    "temp-mail.org", "trashmail.com", "sharklasers.com", "getnada.com", "maildrop.cc",
    "example.com", "example.org", "test.com",
)  # fmt: skip
_TEST_WORDS = re.compile(
    r"^\W*(test(ing)?( mail| email| message)?|dummy|sample|demo|asdf+|qwerty|abc+|xyz+|123+|"
    r"h+i+|hello+|hey+|check(ing)?|ignore( this)?)\W*$",
    re.I,
)
_SPAM_WORDS = re.compile(
    r"\b(unsubscribe|lottery|you (have )?won|winner|jackpot|casino|betting|viagra|crypto ?currency|"
    r"bitcoin|forex|investment opportunity|guaranteed (income|returns?)|earn \$?\d+|make money|"
    r"work from home|loan (offer|approved)|pre-?approved|credit score|limited time offer|act now|"
    r"click here|buy now|100% free|risk[- ]free|seo services?|backlinks?|increase your (traffic|sales)|"
    r"wire transfer|inheritance|beneficiary|dear (friend|customer|user)|verify your account|"
    r"account (has been )?suspended)\b",
    re.I,
)


def classify(m: mb.Incoming) -> tuple[str, str]:
    """(tag, why). Tags: inbox, spam, dummy."""
    domain = m.from_email.rpartition("@")[2]
    text = f"{m.subject}\n{m.body}".strip()
    if not m.subject.strip() and not m.body.strip():
        return "dummy", "It has no subject and no text"
    if domain in _THROWAWAY:
        return "dummy", f"It came from a throwaway address ({domain})"
    if _TEST_WORDS.match(m.subject or m.body) and len(m.body.strip()) < 60:
        return "dummy", "It reads like a test message"
    hits = sorted({h.group(0).lower() for h in _SPAM_WORDS.finditer(text)})
    if len(hits) >= 3 or (m.bulk and len(hits) >= 2):
        why = "It was sent in bulk and " if m.bulk else "It "
        return "spam", f"{why}uses wording typical of spam: {', '.join(hits[:4])}"
    return "inbox", ""


# ── mailboxes ─────────────────────────────────────────────────────────────
def seal(password: str) -> bytes:
    return CredentialVault().encrypt(password).to_bytes()


def server_of(box: Mailbox, password: str | None = None) -> mb.Server:
    secret = password
    if secret is None:
        secret = CredentialVault().decrypt(EncryptedSecret.from_bytes(box.encrypted_password))
    return mb.Server(box.imap_host, box.imap_port, box.smtp_host, box.smtp_port, box.username, secret)


async def company_box(db: AsyncSession, workspace_id: uuid.UUID, *, lock: bool = False) -> Mailbox | None:
    q = select(Mailbox).where(Mailbox.workspace_id == workspace_id, Mailbox.owner_id.is_(None))
    return (await db.execute(q.with_for_update() if lock else q)).scalar_one_or_none()


async def sync(db: AsyncSession, box: Mailbox) -> int:
    """Bring in mail that arrived since the last look. Returns how many are new.
    The caller commits. A mailbox that can't be read keeps its place and says why."""
    from apps.crm_api.services import automation  # it imports the steps, which import us

    box.last_check_at = datetime.now(UTC)
    try:
        found, validity = await asyncio.to_thread(mb.fetch, server_of(box), box.last_uid, box.uid_validity)
    except mb.MailboxError as exc:
        box.last_error = str(exc)
        box.status = "connected" if exc.again else "error"
        await db.flush()
        return 0
    box.status, box.last_error = "connected", None
    if box.uid_validity is not None and box.uid_validity != validity:
        box.last_uid = 0  # the server renumbered the mailbox: its old numbers mean nothing now
    box.uid_validity = validity
    known = set(
        (
            await db.execute(
                select(MailMessage.uid).where(
                    MailMessage.mailbox_id == box.id, MailMessage.uid.in_([m.uid for m in found])
                )
            )
        ).scalars()
    ) if found else set()  # fmt: skip
    new = 0
    for m in found:
        box.last_uid = max(box.last_uid, m.uid)
        if m.uid in known or not m.from_email or m.from_email == box.address.lower():
            continue  # already read, unreadable, or our own sent copy
        tag, why = classify(m)
        row = MailMessage(
            workspace_id=box.workspace_id, mailbox_id=box.id, uid=m.uid, message_id=m.message_id or None,
            references=m.references or None, from_email=m.from_email, from_name=m.from_name or None,
            to=m.to or None, subject=m.subject, body=m.body, received_at=m.received_at,
            tag=tag, tag_reason=why or None, tagged_by="rule",
        )  # fmt: skip
        db.add(row)
        await db.flush()
        await automation.note(db, box.workspace_id, "Email Received", row.id)
        new += 1
    await db.flush()
    return new


async def sync_due(limit: int = 50) -> int:
    """Read every connected mailbox that is due. For the worker and the local ticker."""
    before = datetime.now(UTC) - EVERY
    async with db_session.get_sessionmaker()() as db:
        ids = list(
            (
                await db.execute(
                    select(Mailbox.id)
                    .where(
                        Mailbox.status == "connected",
                        (Mailbox.last_check_at.is_(None)) | (Mailbox.last_check_at < before),
                    )
                    .limit(limit)
                )
            ).scalars()
        )
    new = 0
    for box_id in ids:
        try:
            async with db_session.get_sessionmaker()() as db:
                box = (
                    await db.execute(select(Mailbox).where(Mailbox.id == box_id).with_for_update(skip_locked=True))
                ).scalar_one_or_none()  # fmt: skip
                if box is None:
                    continue
                new += await sync(db, box)
                await db.commit()
        except Exception:  # one broken mailbox must not stop the others
            log.exception("mail: reading mailbox %s failed", box_id)
    return new


# ── replies ───────────────────────────────────────────────────────────────
def reply_subject(subject: str) -> str:
    subject = " ".join(subject.split())
    return (subject if subject.lower().startswith("re:") else f"Re: {subject or '(no subject)'}")[:300]


async def draft(
    db: AsyncSession, message: MailMessage, *, body: str, written_by: str,
    created_by: uuid.UUID | None = None, automation_name: str | None = None,
) -> MailReply:  # fmt: skip
    """Write (or rewrite) the one waiting reply to this email. Sends nothing."""
    existing = (
        await db.execute(
            select(MailReply)
            .where(MailReply.message_id == message.id, MailReply.status == "draft")
            .with_for_update()
        )
    ).scalar_one_or_none()
    if existing is not None:
        existing.body, existing.written_by = body[:20_000], written_by
        existing.automation_name, existing.error = automation_name, None
        await db.flush()
        return existing
    reply = MailReply(
        workspace_id=message.workspace_id, created_by=created_by, message_id=message.id,
        subject=reply_subject(message.subject), body=body[:20_000], status="draft",
        written_by=written_by, automation_name=automation_name,
    )  # fmt: skip
    db.add(reply)
    await db.flush()
    return reply


async def write_with_nova(message: MailMessage, guidance: str = "") -> str:
    """Nova's words for a reply. Counts as one of the month's Nova questions."""
    from apps.crm_api.services import nova  # it builds on the automation steps

    ask = (
        "Write a reply to the email below, as plain text ready to send. Be brief, polite and "
        "specific to what they wrote. Don't invent facts, prices, dates or promises: where one "
        "is needed, leave a short [bracketed note] for the person who will check it. No subject "
        "line and no placeholder name: end with 'Regards'."
    )
    if guidance.strip():
        ask += f"\nWhat the reply should do: {guidance.strip()[:1000]}"
    facts = (
        f"From: {message.from_name or ''} <{message.from_email}>\nSubject: {message.subject}\n"
        f"Email:\n{message.body[:6000]}"
    )
    return await nova.writes(message.workspace_id, ask, facts)


async def send_reply(db: AsyncSession, reply: MailReply, message: MailMessage, box: Mailbox, by: uuid.UUID) -> None:
    """Send a draft from the mailbox. Raises MailboxError; the draft keeps the reason."""
    try:
        sent_id = await asyncio.to_thread(
            mb.send, server_of(box), from_address=box.address, from_name=box.display_name or "",
            to=message.from_email, subject=reply.subject, body=reply.body,
            in_reply_to=message.message_id or "", references=message.references or "",
        )  # fmt: skip
    except mb.MailboxError as exc:
        reply.error = str(exc)
        await db.flush()
        raise
    reply.status, reply.sent_by, reply.sent_at = "sent", by, datetime.now(UTC)
    reply.sent_message_id, reply.error = sent_id[:400], None
    await db.flush()


__all__ = [
    "EVERY", "classify", "company_box", "draft", "reply_subject", "seal", "send_reply", "server_of",
    "sync", "sync_due", "write_with_nova",
]  # fmt: skip
