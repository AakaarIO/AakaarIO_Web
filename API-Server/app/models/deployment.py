# app/models/deployment.py
# Agent 5 (Deploy) state: one row per deployed app, updated step by step so a
# deploy can be resumed, inspected, or torn down. AWS resource identifiers are
# kept in `resources` so teardown and redeploys are exact, not guessed.

from datetime import datetime, timezone
from enum import Enum
from typing import Optional
from uuid import UUID, uuid4

from sqlmodel import JSON, Column, Field, SQLModel


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class DeploymentStatus(str, Enum):
    PENDING = "PENDING"
    BUNDLED = "BUNDLED"        # Connect done; AWS not configured (artifacts only)
    BUILDING = "BUILDING"
    DEPLOYING = "DEPLOYING"
    LIVE = "LIVE"
    FAILED = "FAILED"
    DELETED = "DELETED"


class AppHealth(str, Enum):
    UNKNOWN = "unknown"
    UP = "up"
    DEGRADED = "degraded"
    DOWN = "down"


class Deployment(SQLModel, table=True):
    __tablename__ = "deployments"

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    user_id: str = Field(index=True, max_length=36)
    project_id: str = Field(index=True, max_length=64)
    app_slug: str = Field(unique=True, index=True, max_length=40)
    app_name: str = Field(default="app", max_length=120)
    status: str = Field(default=DeploymentStatus.PENDING.value, index=True)
    provider: str = Field(default="aws", max_length=16)
    region: Optional[str] = Field(default=None, max_length=32)
    url: Optional[str] = Field(default=None, max_length=300)
    custom_domain: Optional[str] = Field(default=None, max_length=253)
    image_uri: Optional[str] = Field(default=None, max_length=300)
    bundle_key: Optional[str] = Field(default=None, max_length=300)
    bundle_sha256: Optional[str] = Field(default=None, max_length=64)
    steps: list = Field(default_factory=list, sa_column=Column(JSON))
    resources: dict = Field(default_factory=dict, sa_column=Column(JSON))
    error: Optional[str] = Field(default=None, max_length=1000)

    # Agent 6 (Maintenance) health tracking.
    health: str = Field(default=AppHealth.UNKNOWN.value, index=True)
    health_failures: int = Field(default=0)
    health_changed_at: Optional[datetime] = Field(default=None)
    last_health_at: Optional[datetime] = Field(default=None, index=True)

    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class MaintenanceAction(SQLModel, table=True):
    """
    Agent 6's to-do list: what the Maintenance Agent did or must do, usually
    because Orion (its CRM) signalled something about this customer.
    """
    __tablename__ = "maintenance_actions"

    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: str = Field(index=True, max_length=36)
    kind: str = Field(max_length=48, index=True)
    status: str = Field(default="open", max_length=16, index=True)  # open | done
    source_event: Optional[str] = Field(default=None, max_length=64)
    detail: dict = Field(default_factory=dict, sa_column=Column(JSON))
    created_at: datetime = Field(default_factory=utcnow, index=True)
