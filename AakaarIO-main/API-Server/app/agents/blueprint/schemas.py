# app/agents/blueprint/schemas.py
# Pydantic v2 contracts for the Blueprint Agent.
# blueprint.json is the single source of truth every downstream agent consumes,
# so every field here is validated before anything else sees it.

from __future__ import annotations

from enum import Enum
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator


# ── BP-T01 — intent ────────────────────────────────────────────────────────
class SystemType(str, Enum):
    CRUD_APP = "CRUD_APP"
    MARKETPLACE = "MARKETPLACE"
    SAAS_DASHBOARD = "SAAS_DASHBOARD"
    E_COMMERCE = "E_COMMERCE"
    BOOKING_SYSTEM = "BOOKING_SYSTEM"
    FORM_HEAVY = "FORM_HEAVY"
    REAL_TIME = "REAL_TIME"
    LOGISTICS = "LOGISTICS"
    SOCIAL_PLATFORM = "SOCIAL_PLATFORM"
    OTHER = "OTHER"


class ClassificationResult(BaseModel):
    system_type: SystemType
    confidence: float = Field(ge=0.0, le=1.0)
    reasoning: str = ""
    cached: bool = False


# ── BP-T02 — entities ──────────────────────────────────────────────────────
AttributeType = Literal["str", "int", "float", "bool", "datetime", "UUID", "text", "json"]


class AttributeSpec(BaseModel):
    name: str
    type: AttributeType = "str"
    required: bool = True
    unique: bool = False

    @field_validator("name")
    @classmethod
    def snake(cls, v: str) -> str:
        return to_snake(v)


class EntitySpec(BaseModel):
    name: str                       # PascalCase, singular
    attributes: list[AttributeSpec] = Field(default_factory=list)
    is_implied: bool = False        # added by the extractor, not stated by the user
    is_join: bool = False           # bridge/junction entity for an N:M

    @field_validator("name")
    @classmethod
    def pascal(cls, v: str) -> str:
        return to_pascal(v, singular=True)


# ── BP-T03 — relationships ─────────────────────────────────────────────────
Cardinality = Literal["1:1", "1:N", "N:M"]


class RelationshipSpec(BaseModel):
    from_entity: str
    to_entity: str
    cardinality: Cardinality
    through_entity: Optional[str] = None     # required for N:M
    cascade_delete: bool = False

    @field_validator("from_entity", "to_entity", "through_entity")
    @classmethod
    def pascal(cls, v: str | None) -> str | None:
        return to_pascal(v, singular=True) if v else v

    @model_validator(mode="after")
    def nm_needs_bridge(self) -> "RelationshipSpec":
        if self.cardinality == "N:M" and not self.through_entity:
            raise ValueError(
                f"N:M relationship {self.from_entity}<->{self.to_entity} needs a through_entity"
            )
        return self


class RelationshipError(ValueError):
    """Circular FK chain, or an FK pointing at an entity that does not exist."""


# ── BP-T04 — API ───────────────────────────────────────────────────────────
HTTPMethod = Literal["GET", "POST", "PUT", "PATCH", "DELETE"]


class EndpointSpec(BaseModel):
    method: HTTPMethod
    path: str
    handler_name: str
    auth_required: bool = True
    required_role: Optional[str] = None
    request_schema: Optional[str] = None
    response_schema: Optional[str] = None
    entity: Optional[str] = None

    @property
    def key(self) -> str:
        return f"{self.method} {self.path}"


class APIEndpointMap(BaseModel):
    """Keyed 'METHOD /path' — the exact object the Frontend Agent consumes."""
    endpoints: dict[str, EndpointSpec] = Field(default_factory=dict)

    def add(self, ep: EndpointSpec) -> None:
        self.endpoints[ep.key] = ep

    def __len__(self) -> int:
        return len(self.endpoints)

    @property
    def as_list(self) -> list[EndpointSpec]:
        return list(self.endpoints.values())


# ── BP-T05 — schema ────────────────────────────────────────────────────────
class ColumnSpec(BaseModel):
    name: str
    type: str                       # Prisma-flavoured: String, Int, DateTime...
    is_primary: bool = False
    is_foreign_key: bool = False
    references: Optional[str] = None   # target table name
    nullable: bool = False
    unique: bool = False


class TableSpec(BaseModel):
    name: str                       # snake_case
    columns: list[ColumnSpec] = Field(default_factory=list)
    entity: Optional[str] = None    # source EntitySpec name

    @field_validator("name")
    @classmethod
    def snake(cls, v: str) -> str:
        return to_snake(v)

    @property
    def column_names(self) -> list[str]:
        return [c.name for c in self.columns]


# ── BP-T06 — assembled blueprint ───────────────────────────────────────────
class PageSpec(BaseModel):
    name: str
    route: str
    auth_required: bool = True
    components: list[str] = Field(default_factory=list)
    endpoints: list[str] = Field(default_factory=list)   # 'METHOD /path' keys


class AuthModel(BaseModel):
    strategy: Literal["jwt-bearer", "cookie", "api-key"] = "jwt-bearer"
    roles: list[str] = Field(default_factory=lambda: ["USER", "ADMIN"])
    permissions: dict[str, list[str]] = Field(default_factory=dict)


class TechStack(BaseModel):
    backend: str = "Node.js + Express + Prisma (TypeScript)"
    frontend: str = "React + Tailwind CSS"
    database: str = "PostgreSQL"
    auth: str = "JWT (access + refresh)"


class PlanConstraints(BaseModel):
    max_api_endpoints: int = 40
    max_db_tables: int = 20
    max_pages: int = 25


class BlueprintJSON(BaseModel):
    """The single source of truth for Backend, Frontend and Deploy agents."""
    project_id: str
    system_type: SystemType
    app_name: str
    description: str
    pages: list[PageSpec] = Field(default_factory=list)
    api_endpoints: list[EndpointSpec] = Field(default_factory=list)
    db_tables: list[TableSpec] = Field(default_factory=list)
    entities: list[EntitySpec] = Field(default_factory=list)
    relationships: list[RelationshipSpec] = Field(default_factory=list)
    auth_model: AuthModel = Field(default_factory=AuthModel)
    integrations: list[str] = Field(default_factory=list)
    tech_stack: TechStack = Field(default_factory=TechStack)
    warnings: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def non_empty(self) -> "BlueprintJSON":
        if not self.db_tables:
            raise ValueError("blueprint must contain at least one table")
        if not self.api_endpoints:
            raise ValueError("blueprint must contain at least one endpoint")
        return self

    @property
    def table_names(self) -> list[str]:
        return [t.name for t in self.db_tables]


# ── naming helpers (shared by every sub-module) ────────────────────────────
import re as _re

_ACRONYMS = {"api", "id", "url", "ui", "sku", "otp", "jwt"}


# Irregulars first; the suffix rules below handle the rest.
_IRREGULAR_SINGULAR = {
    "people": "person", "children": "child", "men": "man", "women": "woman",
    "data": "data", "media": "media", "status": "status", "address": "address",
    "analysis": "analysis", "series": "series",
}


def singularize(word: str) -> str:
    """
    Light singularisation so 'Customers' and 'Customer' resolve to one entity.
    Deliberately conservative — it only strips endings it is confident about.
    """
    if not word:
        return word
    lower = word.lower()
    if lower in _IRREGULAR_SINGULAR:
        return _IRREGULAR_SINGULAR[lower]
    # Words that merely end in 's' but are already singular.
    if lower.endswith(("ss", "us", "is")):
        return word
    if lower.endswith("ies") and len(word) > 4:
        return word[:-3] + "y"          # Categories -> Category
    if lower.endswith(("ches", "shes", "xes", "zes", "ses")):
        return word[:-2]                # Boxes -> Box, Batches -> Batch
    if lower.endswith("s") and len(word) > 2:
        return word[:-1]                # Customers -> Customer
    return word


def to_pascal(value: str, *, singular: bool = False) -> str:
    """'order_item' / 'order items' / 'orderItem' -> 'OrderItem'"""
    if not value:
        return value
    spaced = _re.sub(r"(?<!^)(?=[A-Z])", " ", value.replace("_", " ").replace("-", " "))
    parts = [p for p in _re.split(r"\s+", spaced) if p]
    if not parts:
        return value
    if singular:
        parts[-1] = singularize(parts[-1])
    return "".join(p.capitalize() for p in parts) or value


def to_snake(value: str) -> str:
    """'OrderItem' -> 'order_item'"""
    if not value:
        return value
    s = _re.sub(r"[\s\-]+", "_", value)
    s = _re.sub(r"(?<!^)(?<![_A-Z])([A-Z])", r"_\1", s)
    return _re.sub(r"_+", "_", s).lower().strip("_")
