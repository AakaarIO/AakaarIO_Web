from __future__ import annotations
from enum import Enum
from typing import Optional
from pydantic import BaseModel, Field


# ── Enums ──────────────────────────────────────────────────────────

class SystemType(str, Enum):
    """10 system types the Intent Classifier can output."""
    CRUD_APP         = "CRUD_APP"
    MARKETPLACE      = "MARKETPLACE"
    SAAS_DASHBOARD   = "SAAS_DASHBOARD"
    E_COMMERCE       = "E_COMMERCE"
    BOOKING_SYSTEM   = "BOOKING_SYSTEM"
    FORM_HEAVY       = "FORM_HEAVY"
    REAL_TIME        = "REAL_TIME"
    LOGISTICS        = "LOGISTICS"
    SOCIAL_PLATFORM  = "SOCIAL_PLATFORM"
    OTHER            = "OTHER"


class Cardinality(str, Enum):
    """Relationship cardinality between entities."""
    ONE_TO_ONE  = "1:1"
    ONE_TO_MANY = "1:N"
    MANY_TO_MANY = "N:M"


class HttpMethod(str, Enum):
    """HTTP methods for API endpoints."""
    GET    = "GET"
    POST   = "POST"
    PUT    = "PUT"
    PATCH  = "PATCH"
    DELETE = "DELETE"


class ColumnType(str, Enum):
    """Database column types — maps Python types to DB types."""
    STRING   = "String"
    INT      = "Int"
    FLOAT    = "Float"
    BOOLEAN  = "Boolean"
    DATETIME = "DateTime"
    UUID     = "String"  # UUID stored as String
    TEXT     = "Text"
    JSON     = "Json"


# ── Sub-module Output Schemas ───────────────────────────────────────

class IntentClassification(BaseModel):
    """Output of BP-T01 Intent Classifier."""
    system_type: SystemType
    confidence: float = Field(ge=0.0, le=1.0)
    reasoning: str


class AttributeSpec(BaseModel):
    """A single attribute/field on an entity."""
    name: str
    type: str          # Python type hint as string e.g. "str", "int", "datetime"
    required: bool = True
    unique: bool = False
    default: Optional[str] = None


class EntitySpec(BaseModel):
    """Output of BP-T02 Entity Extractor — one domain entity."""
    name: str                          # PascalCase e.g. "CustomerOrder"
    table_name: str                    # snake_case e.g. "customer_orders"
    attributes: list[AttributeSpec]
    is_core: bool = True               # False for join/bridge entities
    is_implied: bool = False           # True if implied, not stated by user


class RelationshipSpec(BaseModel):
    """Output of BP-T03 Relationship Mapper — one entity relationship."""
    from_entity: str                   # PascalCase entity name
    to_entity: str                     # PascalCase entity name
    cardinality: Cardinality
    through_entity: Optional[str] = None  # for N:M relationships
    cascade_delete: bool = False


class APIEndpoint(BaseModel):
    """A single REST API endpoint."""
    method: HttpMethod
    path: str                          # e.g. "/api/v1/customers/{id}"
    description: str
    auth_required: bool = True
    handler_name: str                  # e.g. "get_customer_by_id"
    entity: Optional[str] = None       # which entity this endpoint serves


class APIEndpointMap(BaseModel):
    """Output of BP-T04 API Planner — full REST endpoint map."""
    endpoints: list[APIEndpoint]
    base_path: str = "/api/v1"


class ColumnSpec(BaseModel):
    """A single database column."""
    name: str                          # snake_case
    type: ColumnType
    primary_key: bool = False
    nullable: bool = False
    unique: bool = False
    foreign_key: Optional[str] = None  # e.g. "users.id"
    default: Optional[str] = None


class TableSpec(BaseModel):
    """Output of BP-T05 Schema Planner — one database table."""
    table_name: str                    # snake_case
    entity_name: str                   # PascalCase — matches EntitySpec.name
    columns: list[ColumnSpec]


class PageSpec(BaseModel):
    """A frontend page to be generated."""
    name: str                          # e.g. "CustomerListPage"
    path: str                          # e.g. "/customers"
    entity: Optional[str] = None       # which entity this page manages
    auth_required: bool = True
    page_type: str                     # "list", "detail", "form", "dashboard", "auth"


class AuthModel(BaseModel):
    """Authentication and authorization model."""
    roles: list[str]                   # e.g. ["ADMIN", "USER"]
    permissions: dict[str, list[str]]  # role → list of allowed handler_names


class TechStack(BaseModel):
    """Technology stack for the generated application."""
    backend: str = "Express.js + TypeScript + Prisma"
    database: str = "PostgreSQL"
    authentication: str = "JWT"
    frontend: str = "React + TypeScript + Tailwind"


# ── Main BlueprintJSON Schema ───────────────────────────────────────

class BlueprintJSON(BaseModel):
    """
    The single source of truth produced by the Blueprint Agent.
    Every downstream agent (Backend, Frontend, Deploy) reads this.
    Must be fully validated before anything else runs.
    """
    # Core identification
    blueprint_id: str                  # unique ID for this blueprint
    version: str = "1.0.0"
    created_at: str                    # ISO timestamp

    # User input
    original_request: str              # raw user description
    system_type: SystemType            # classified system type
    confidence: float                  # classification confidence

    # Sub-module outputs
    entities: list[EntitySpec]
    relationships: list[RelationshipSpec]
    api_endpoints: APIEndpointMap
    db_tables: list[TableSpec]
    pages: list[PageSpec]
    auth_model: AuthModel
    tech_stack: TechStack

    class Config:
        # Allow enum values in JSON serialization
        use_enum_values = True