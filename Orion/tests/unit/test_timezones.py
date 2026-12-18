"""One zone per person: user, then workspace, then Asia/Kolkata."""

from __future__ import annotations

from datetime import UTC, date, datetime
from types import SimpleNamespace

from apps.crm_api.services.notices import _span
from apps.crm_api.services.work import day_of, end_of, start_of, today
from shared.notifications.templates import _when
from shared.timezones import DEFAULT_TIMEZONE, abbreviation, is_valid, zone, zone_for

NY = zone("America/New_York")


def test_names_are_checked() -> None:
    assert is_valid("Asia/Kolkata") and is_valid("America/New_York") and is_valid("UTC")
    for bad in (None, "", "Mars/Olympus", "../etc/passwd", "/etc/localtime", "x" * 65):
        assert not is_valid(bad)


def test_fallback_order() -> None:
    assert zone().key == DEFAULT_TIMEZONE
    assert zone(None, "Europe/London").key == "Europe/London"
    assert zone("Nope/Nope", "UTC").key == "UTC"
    user, ws = SimpleNamespace(timezone="America/New_York"), SimpleNamespace(timezone="UTC")
    assert zone_for(user, ws).key == "America/New_York"
    assert zone_for(SimpleNamespace(timezone=None), ws).key == "UTC"
    assert zone_for(None, None).key == "Asia/Kolkata"


def test_day_boundaries_ist_by_default() -> None:
    assert start_of(date(2026, 3, 10)) == datetime(2026, 3, 9, 18, 30, tzinfo=UTC)
    assert end_of(date(2026, 3, 10)) == datetime(2026, 3, 10, 18, 30, tzinfo=UTC)
    assert day_of(datetime(2026, 3, 9, 19, 0, tzinfo=UTC)) == date(2026, 3, 10)


def test_day_boundaries_follow_us_daylight_saving() -> None:
    # DST starts 8 March 2026 in New York: EST (-5) before, EDT (-4) after.
    assert start_of(date(2026, 3, 7), NY) == datetime(2026, 3, 7, 5, 0, tzinfo=UTC)
    assert start_of(date(2026, 3, 9), NY) == datetime(2026, 3, 9, 4, 0, tzinfo=UTC)
    assert end_of(date(2026, 3, 8), NY) == datetime(2026, 3, 9, 4, 0, tzinfo=UTC)
    assert day_of(datetime(2026, 3, 9, 3, 0, tzinfo=UTC), NY) == date(2026, 3, 8)


def test_utc() -> None:
    utc = zone("UTC")
    assert start_of(date(2026, 1, 1), utc) == datetime(2026, 1, 1, tzinfo=UTC)
    assert isinstance(today(utc), date)


def test_abbreviations() -> None:
    assert abbreviation(datetime(2026, 1, 15, tzinfo=UTC), NY) == "EST"
    assert abbreviation(datetime(2026, 7, 15, tzinfo=UTC), NY) == "EDT"
    assert abbreviation(datetime(2026, 7, 15, tzinfo=UTC), zone()) == "IST"


def test_meeting_time_is_in_the_readers_zone() -> None:
    start = datetime(2026, 7, 1, 14, 0, tzinfo=UTC)
    end = datetime(2026, 7, 1, 15, 0, tzinfo=UTC)
    assert _span(start, end) == "Wed, 01 Jul 2026, 07:30 PM to 08:30 PM IST"
    assert _span(start, end, NY) == "Wed, 01 Jul 2026, 10:00 AM to 11:00 AM EDT"
    assert _span(start, end, zone("UTC")) == "Wed, 01 Jul 2026, 02:00 PM to 03:00 PM UTC"


def test_email_times_name_the_zone() -> None:
    at = datetime(2026, 1, 15, 14, 0, tzinfo=UTC)
    assert _when(at) == "15 Jan 2026, 19:30 IST (14:00 UTC)"
    assert _when(at, "America/New_York") == "15 Jan 2026, 09:00 EST (14:00 UTC)"
