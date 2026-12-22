"""Repeating meetings: the rules a series' dates must follow.

A series is saved as one calendar event per date, sharing a series_id, so a
date can be moved or cancelled alone. Used by Calendar and Sync-up.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from pydantic import BaseModel

#: Most dates one repeating meeting can have.
MAX_DATES = 60
#: How far past its first date a series can run.
SERIES_SPAN = timedelta(days=366)


class Occurrence(BaseModel):
    """One more date of a repeating meeting."""

    start_at: datetime
    end_at: datetime


def check_span(start_at: datetime, end_at: datetime, all_day: bool) -> None:
    """Raise ValueError unless this is a valid meeting time."""
    if start_at.tzinfo is None or end_at.tzinfo is None:
        raise ValueError("start_at and end_at need a timezone")
    if end_at <= start_at:
        raise ValueError("end_at must be after start_at")
    # An all-day event spans midnight to midnight: 25 hours on a clock-change day.
    if end_at - start_at > (timedelta(hours=25) if all_day else timedelta(days=1)):
        raise ValueError("a meeting can last at most a day")


def check_repeats(start_at: datetime, repeats: list[Occurrence], all_day: bool) -> None:
    """Raise ValueError unless the later dates fit the series rules; sorts them."""
    seen = {start_at}
    for r in repeats:
        check_span(r.start_at, r.end_at, all_day)
        if r.start_at <= start_at:
            raise ValueError("repeats must come after the first date")
        if r.start_at - start_at > SERIES_SPAN:
            raise ValueError("a repeating meeting can run for at most a year")
        if r.start_at in seen:
            raise ValueError("each date can be used once")
        seen.add(r.start_at)
    repeats.sort(key=lambda r: r.start_at)


__all__ = ["MAX_DATES", "SERIES_SPAN", "Occurrence", "check_repeats", "check_span"]
