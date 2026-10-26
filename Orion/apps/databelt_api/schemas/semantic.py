"""Request/response schemas for the semantic query API."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

from apps.databelt_api.semantic.compiler import Filter

Scalar = str | int | float | bool | None


class MetricFilter(BaseModel):
    column: str = Field(max_length=100)
    op: Literal["=", "!=", "<", "<=", ">", ">=", "in", "not in", "is null", "is not null"] = "="
    value: Scalar | list[Scalar] = None

    def to_filter(self) -> Filter:
        return Filter(column=self.column, op=self.op, value=self.value)


class MetricQueryRequest(BaseModel):
    dimensions: list[str] = Field(default_factory=list, max_length=20)
    filters: list[MetricFilter] = Field(default_factory=list, max_length=20)


class MetricQueryResponse(BaseModel):
    columns: list[str]
    rows: list[list[Any]]
    row_count: int


class MetricSummary(BaseModel):
    name: str
    description: str
    aggregation: str
    dimensions: list[str]


__all__ = ["MetricFilter", "MetricQueryRequest", "MetricQueryResponse", "MetricSummary"]
