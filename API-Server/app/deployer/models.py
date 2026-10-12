"""Additive deployment schema. Sources and secrets never appear in public DTOs."""

from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import UniqueConstraint
from sqlmodel import SQLModel, Field, Column, JSON


def now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def identifier():
    return uuid4().hex


class Application(SQLModel, table=True):
    __tablename__ = "deploy_applications"
    id: str = Field(default_factory=identifier, primary_key=True)
    owner_id: str = Field(index=True)
    name: str
    created_at: datetime = Field(default_factory=now)


class Environment(SQLModel, table=True):
    __tablename__ = "deploy_environments"
    __table_args__ = (UniqueConstraint("application_id", "name"),)
    id: str = Field(default_factory=identifier, primary_key=True)
    application_id: str = Field(foreign_key="deploy_applications.id", index=True)
    name: str
    active_id: str | None = None
    previous_id: str | None = None


class Deployment(SQLModel, table=True):
    __tablename__ = "deploy_releases"
    __table_args__ = (UniqueConstraint("application_id", "request_key"),)
    id: str = Field(default_factory=identifier, primary_key=True)
    application_id: str = Field(foreign_key="deploy_applications.id", index=True)
    environment: str = Field(index=True)
    request_key: str
    request_hash: str
    source_hash: str
    revision: str = ""
    source: dict = Field(default_factory=dict, sa_column=Column(JSON))
    config: dict = Field(default_factory=dict, sa_column=Column(JSON))
    # Snapshot encrypted runtime values so queue delays cannot change a release.
    secrets: str = ""
    status: str = Field(default="queued", index=True)
    framework: str = ""
    artifact: str = ""
    runtime_id: str = ""
    url: str = ""
    error_code: str = ""
    error: str = ""
    rollback_of: str | None = None
    operation: str = "deploy"
    cancel_requested: bool = False
    attempts: int = 0
    created_at: datetime = Field(default_factory=now, index=True)
    started_at: datetime | None = None
    finished_at: datetime | None = None
    expires_at: datetime | None = None
    health: str = "unknown"
    health_failures: int = 0
    checked_at: datetime | None = None


class DeploymentLog(SQLModel, table=True):
    __tablename__ = "deploy_logs"
    id: int | None = Field(default=None, primary_key=True)
    deployment_id: str = Field(foreign_key="deploy_releases.id", index=True)
    created_at: datetime = Field(default_factory=now)
    stage: str
    message: str


class SecretReference(SQLModel, table=True):
    __tablename__ = "deploy_secrets"
    __table_args__ = (UniqueConstraint("application_id", "environment", "name"),)
    id: str = Field(default_factory=identifier, primary_key=True)
    application_id: str = Field(foreign_key="deploy_applications.id", index=True)
    environment: str
    name: str
    ciphertext: str
    updated_at: datetime = Field(default_factory=now)


class Domain(SQLModel, table=True):
    __tablename__ = "deploy_domains"
    id: str = Field(default_factory=identifier, primary_key=True)
    application_id: str = Field(foreign_key="deploy_applications.id", index=True)
    hostname: str = Field(unique=True)
    token: str = Field(default_factory=identifier)
    status: str = "pending_dns"
    certificate_status: str = "pending"
    certificate_expires_at: datetime | None = None
    checked_at: datetime | None = None
    diagnostic: str = "Add the TXT and CNAME records, then verify."


class DeploymentAudit(SQLModel, table=True):
    __tablename__ = "deploy_audit"
    id: int | None = Field(default=None, primary_key=True)
    application_id: str = Field(index=True)
    actor: str
    action: str
    target: str
    created_at: datetime = Field(default_factory=now)


class WorkerHeartbeat(SQLModel, table=True):
    __tablename__ = "deploy_worker"
    id: str = Field(default="docker", primary_key=True)
    checked_at: datetime = Field(default_factory=now)
    status: str = "starting"


class RuntimeSample(SQLModel, table=True):
    __tablename__ = "deploy_runtime_samples"
    deployment_id: str = Field(primary_key=True, foreign_key="deploy_releases.id")
    checked_at: datetime = Field(default_factory=now)
    metrics: dict = Field(default_factory=dict, sa_column=Column(JSON))
    logs: str = ""


class BuildProfile(SQLModel, table=True):
    """Default build settings; each queued release still owns an immutable snapshot."""

    __tablename__ = "deploy_build_profiles"
    application_id: str = Field(primary_key=True, foreign_key="deploy_applications.id")
    config: dict = Field(default_factory=dict, sa_column=Column(JSON))
    updated_at: datetime = Field(default_factory=now)


class DNSConnection(SQLModel, table=True):
    __tablename__ = "deploy_dns_connections"
    application_id: str = Field(primary_key=True, foreign_key="deploy_applications.id")
    provider: str = "cloudflare"
    ciphertext: str
    version: str = Field(default_factory=identifier)
    updated_at: datetime = Field(default_factory=now)


class DNSChange(SQLModel, table=True):
    __tablename__ = "deploy_dns_changes"
    id: str = Field(default_factory=identifier, primary_key=True)
    application_id: str = Field(index=True, foreign_key="deploy_applications.id")
    domain_id: str
    connection_version: str
    zone_id: str
    zone_name: str
    records: list = Field(default_factory=list, sa_column=Column(JSON))
    status: str = "review"
    diagnostic: str = "Review the proposed records before authorizing changes"
    created_at: datetime = Field(default_factory=now)
    approved_at: datetime | None = None
