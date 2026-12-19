"""iCalendar (RFC 5545) invites for meeting emails.

A meeting email carries one of these so Gmail, Outlook and Apple Mail show
"Add to calendar" / "Yes, No, Maybe". The same UID is used for the meeting's
whole life, and SEQUENCE grows with every change, so a reschedule or a
cancellation updates the copy already in someone's calendar instead of adding
a second one.
"""

from __future__ import annotations

import time
import uuid
from collections.abc import Iterable
from datetime import UTC, datetime

#: Domain part of every UID ORION issues; stable, so updates find the old copy.
UID_DOMAIN = "orion.aakaario.com"


def _escape(text: str) -> str:
    """TEXT value escaping (RFC 5545 §3.3.11)."""
    return (
        text.replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\r\n", "\\n")
        .replace("\n", "\\n")
        .replace("\r", "")
    )


def _param(text: str) -> str:
    """A parameter value such as CN: quoted, with characters that would end it removed."""
    return '"' + "".join(ch for ch in text if ch not in '"\r\n;:') + '"'


def _stamp(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")


def _fold(line: str) -> str:
    """Lines longer than 75 octets continue on the next line after a space."""
    raw = line.encode("utf-8")
    if len(raw) <= 75:
        return line
    out: list[str] = []
    chunk = b""
    for ch in line:
        piece = ch.encode("utf-8")
        if len(chunk) + len(piece) > (75 if not out else 74):
            out.append(chunk.decode("utf-8"))
            chunk = b""
        chunk += piece
    out.append(chunk.decode("utf-8"))
    return "\r\n ".join(out)


def meeting_ics(
    *,
    event_id: uuid.UUID,
    method: str,
    title: str,
    start_at: datetime,
    end_at: datetime,
    organiser_name: str,
    organiser_email: str | None,
    attendees: Iterable[str],
    location: str | None = None,
    join_url: str | None = None,
    description: str | None = None,
    sequence: int | None = None,
) -> str:
    """One VEVENT. `method` is REQUEST (new or changed) or CANCEL."""
    if method not in ("REQUEST", "CANCEL"):
        raise ValueError(f"unsupported iCalendar method {method!r}")
    now = datetime.now(UTC)
    notes = "\n".join(
        part for part in (description, f"Join: {join_url}" if join_url else None) if part
    )
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//AakaarIO//ORION//EN",
        "CALSCALE:GREGORIAN",
        f"METHOD:{method}",
        "BEGIN:VEVENT",
        f"UID:{event_id}@{UID_DOMAIN}",
        f"SEQUENCE:{sequence if sequence is not None else int(time.time())}",
        f"DTSTAMP:{_stamp(now)}",
        f"DTSTART:{_stamp(start_at)}",
        f"DTEND:{_stamp(end_at)}",
        f"SUMMARY:{_escape(title)}",
        f"STATUS:{'CANCELLED' if method == 'CANCEL' else 'CONFIRMED'}",
    ]
    if location:
        lines.append(f"LOCATION:{_escape(location)}")
    elif join_url:
        lines.append(f"LOCATION:{_escape(join_url)}")
    if join_url:
        lines.append(f"URL:{join_url.strip()}")
    if notes:
        lines.append(f"DESCRIPTION:{_escape(notes)}")
    if organiser_email:
        lines.append(f"ORGANIZER;CN={_param(organiser_name)}:mailto:{organiser_email}")
    for email in sorted({a.strip().lower() for a in attendees if a and "@" in a}):
        lines.append(
            "ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:" + email
        )
    lines += ["END:VEVENT", "END:VCALENDAR"]
    return "\r\n".join(_fold(line) for line in lines) + "\r\n"


def retarget(ics: str, old: str, new: str) -> str:
    """The same invite with `old` (the meeting's own link) swapped for `new`
    (the reader's tracked link), keeping the lines folded as the format needs."""
    lines = ics.replace("\r\n ", "").split("\r\n")
    swapped = [line.replace(old, new) for line in lines]
    return "\r\n".join(_fold(line) if line else line for line in swapped)


__all__ = ["UID_DOMAIN", "meeting_ics", "retarget"]
