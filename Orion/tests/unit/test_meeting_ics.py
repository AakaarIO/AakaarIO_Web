"""The .ics invite attached to meeting emails (shared/notifications/ics.py)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta, timezone

import pytest

from shared.notifications.ics import meeting_ics

EVENT = uuid.UUID("12345678-1234-5678-1234-567812345678")
START = datetime(2027, 3, 31, 15, 30, tzinfo=timezone(timedelta(hours=5, minutes=30)))


def _ics(**kw: object) -> str:
    args: dict[str, object] = {
        "event_id": EVENT,
        "method": "REQUEST",
        "title": "Quarterly review",
        "start_at": START,
        "end_at": START + timedelta(hours=1),
        "organiser_name": "Asha Rao",
        "organiser_email": "asha@example.com",
        "attendees": ["Nia@Example.com", "nia@example.com", "dev@example.com", "not-an-email"],
    }
    args.update(kw)
    return meeting_ics(**args)  # type: ignore[arg-type]


def _unfold(ics: str) -> str:
    """Folded lines joined back up (RFC 5545 §3.1), for searching."""
    return ics.replace("\r\n ", "")


def test_times_are_utc_and_lines_end_with_crlf() -> None:
    ics = _ics()
    assert "DTSTART:20270331T100000Z" in ics  # 15:30 IST
    assert "DTEND:20270331T110000Z" in ics
    assert ics.startswith("BEGIN:VCALENDAR\r\n") and ics.endswith("END:VCALENDAR\r\n")
    assert "\n" not in ics.replace("\r\n", "")


def test_one_uid_per_meeting_and_attendees_deduplicated() -> None:
    ics = _unfold(_ics())
    assert f"UID:{EVENT}@orion.aakaario.com" in ics
    assert ics.count("mailto:nia@example.com") == 1
    assert "not-an-email" not in ics
    assert 'ORGANIZER;CN="Asha Rao":mailto:asha@example.com' in ics


def test_text_is_escaped_and_long_lines_fold() -> None:
    ics = _ics(title="Plan; budget, and\nnext steps", description="x" * 200)
    assert "SUMMARY:Plan\\; budget\\, and\\nnext steps" in _unfold(ics)
    assert "x" * 200 in _unfold(ics)
    for line in ics.split("\r\n"):
        assert len(line.encode()) <= 75


def test_cancel_marks_it_cancelled() -> None:
    ics = _ics(method="CANCEL")
    assert "METHOD:CANCEL" in ics and "STATUS:CANCELLED" in ics


def test_a_join_link_is_included() -> None:
    ics = _ics(join_url="https://meet.example.com/abc")
    assert "URL:https://meet.example.com/abc" in ics
    assert "LOCATION:https://meet.example.com/abc" in ics  # no place given: the link


def test_only_request_and_cancel() -> None:
    with pytest.raises(ValueError):
        _ics(method="PUBLISH")


def test_the_organiser_name_cannot_break_the_line() -> None:
    ics = _unfold(_ics(organiser_name='Eve"; MAILTO:evil@x.com\r\nATTENDEE:x'))
    organiser = next(line for line in ics.split("\r\n") if line.startswith("ORGANIZER"))
    assert organiser.endswith(":mailto:asha@example.com")
    assert "\r\nATTENDEE:x" not in ics


def test_now_is_utc() -> None:
    assert "DTSTAMP:" + datetime.now(UTC).strftime("%Y%m%d") in _ics()
