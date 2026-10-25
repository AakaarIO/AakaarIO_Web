"""Request/response schemas for the semantic query API."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel


class MetricQueryRequest(BaseModel):
    dimensions: list[str] = []
    filters: list[str] = []


class MetricQueryResponse(BaseModel):
    columns: list[str]
    rows: list[list[Any]]
    row_count: int


class MetricSummary(BaseModel):
    name: str
    description: str
    aggregation: str
    dimensions: list[str]


__all__ = ["MetricQueryRequest", "MetricQueryResponse", "MetricSummary"]
