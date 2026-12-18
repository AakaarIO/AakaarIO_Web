"""One answer to "what time is it for this person?".

A user's own zone wins, then their workspace's, then India Standard Time (the
zone ORION always assumed, so nobody who set nothing sees a change).
"""

from __future__ import annotations

from datetime import datetime
from functools import lru_cache
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

DEFAULT_TIMEZONE = "Asia/Kolkata"


@lru_cache(maxsize=256)
def _load(name: str) -> ZoneInfo:
    return ZoneInfo(name)


def is_valid(name: str | None) -> bool:
    """A real IANA zone name such as "America/New_York"."""
    if not name or len(name) > 64 or name.startswith("/") or ".." in name:
        return False
    try:
        _load(name)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        return False
    return True


def zone(*names: str | None) -> ZoneInfo:
    """The first valid zone among `names` (user's, then workspace's), else IST."""
    for name in names:
        if is_valid(name):
            return _load(name)  # type: ignore[arg-type]
    return _load(DEFAULT_TIMEZONE)


def zone_for(user: Any = None, workspace: Any = None) -> ZoneInfo:
    return zone(getattr(user, "timezone", None), getattr(workspace, "timezone", None))


def abbreviation(moment: datetime, tz: ZoneInfo) -> str:
    """The zone's short name (IST, EST, PDT), or a "+04" style offset if it has none."""
    return moment.astimezone(tz).tzname() or "UTC"


DEFAULT_ZONE = zone()

__all__ = ["DEFAULT_TIMEZONE", "DEFAULT_ZONE", "abbreviation", "is_valid", "zone", "zone_for"]
