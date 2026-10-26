"""Request/response schemas for the ad-hoc Warehouse query endpoint."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel


class WarehouseQueryRequest(BaseModel):
    sql: str


class WarehouseQueryResponse(BaseModel):
    columns: list[str]
    rows: list[list[Any]]
    row_count: int
    truncated: bool = False


__all__ = ["WarehouseQueryRequest", "WarehouseQueryResponse"]
