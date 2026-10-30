"""Shared request/response shapes across Data Belt entities.

Deliberately duplicated from `apps.crm_api.schemas.common` rather than
imported from there: the two apps are independently deployable services
(architecture doc), and this generic three-field wrapper is cheap enough
that sharing it is not worth blurring that boundary.
"""

from __future__ import annotations

from typing import Generic, TypeVar

from pydantic import BaseModel

ItemT = TypeVar("ItemT")


class PageResponse(BaseModel, Generic[ItemT]):
    items: list[ItemT]
    total: int
    limit: int
    offset: int


__all__ = ["PageResponse"]
