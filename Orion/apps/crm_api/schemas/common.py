"""Shared request/response shapes across CRM entities."""

from __future__ import annotations

import re
from typing import Annotated, Generic, TypeVar

from pydantic import AfterValidator, BaseModel

ItemT = TypeVar("ItemT")


class PageResponse(BaseModel, Generic[ItemT]):
    items: list[ItemT]
    total: int
    limit: int
    offset: int


__all__ = ["PageResponse", "Phone"]


def _phone(value: str | None) -> str | None:
    """7 to 15 digits (E.164 allows at most 15), with spaces, + ( ) - . allowed.
    Empty means no phone (QA ORN-38: a 35-digit number was accepted)."""
    if value is None or not value.strip():
        return None
    text = value.strip()
    if not re.fullmatch(r"[+()\d\s.-]+", text):
        raise ValueError("Use digits, spaces and + ( ) - only")
    digits = len(re.sub(r"\D", "", text))
    if digits < 7:
        raise ValueError("A phone number needs at least 7 digits")
    if digits > 15:
        raise ValueError("A phone number has at most 15 digits, country code included")
    return text


#: A phone number field: checked, or None when left empty.
Phone = Annotated[str | None, AfterValidator(_phone)]
