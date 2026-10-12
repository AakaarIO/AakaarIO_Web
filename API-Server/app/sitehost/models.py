# app/sitehost/models.py
#
# Persistence and lifecycle for the Site Host engine.
#
#   DeployTarget  one per (project, environment): owns the public host label
#                 (slug) and points at the release that is currently live.
#   Deployment    one build + release attempt of a project's files.
#   DeployLog     the ordered log lines of a deployment (build output, system
#                 messages, verification results).
#
# Release activation is a single pointer change on the target
# (active_deployment_id), made only after the new release has passed
# verification, so production never serves a half-built or unverified version.

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Optional
from uuid import uuid4

from sqlmodel import Field, SQLModel, UniqueConstraint


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return uuid4().hex


class DeployStatus(str, Enum):
    QUEUED = "QUEUED"          # accepted, waiting for a worker
    BUILDING = "BUILDING"      # validate → scan → build → package
    VERIFYING = "VERIFYING"    # a candidate release is being checked, not yet live
    LIVE = "LIVE"              # the release serving traffic for its target
    SUPERSEDED = "SUPERSEDED"  # was live, replaced by a newer release; can be rolled back to
    ROLLING_BACK = "ROLLING_BACK"  # an older release is being re-verified to go live again
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"


# The only legal transitions. Anything else is a bug and is rejected.
VALID_TRANSITIONS: dict[DeployStatus, set[DeployStatus]] = {
    DeployStatus.QUEUED: {DeployStatus.BUILDING, DeployStatus.CANCELLED, DeployStatus.FAILED},
    DeployStatus.BUILDING: {DeployStatus.VERIFYING, DeployStatus.FAILED, DeployStatus.CANCELLED},
    DeployStatus.VERIFYING: {DeployStatus.LIVE, DeployStatus.FAILED, DeployStatus.CANCELLED},
    DeployStatus.LIVE: {DeployStatus.SUPERSEDED},
    # a rollback re-verifies the old release; if that fails it goes back to SUPERSEDED
    # and whatever was live stays live
    DeployStatus.SUPERSEDED: {DeployStatus.ROLLING_BACK},
    DeployStatus.ROLLING_BACK: {DeployStatus.LIVE, DeployStatus.SUPERSEDED},
    DeployStatus.FAILED: set(),     # terminal
    DeployStatus.CANCELLED: set(),  # terminal
}
TERMINAL = {DeployStatus.FAILED, DeployStatus.CANCELLED}
IN_PROGRESS = {DeployStatus.QUEUED, DeployStatus.BUILDING, DeployStatus.VERIFYING, DeployStatus.ROLLING_BACK}

ENVIRONMENTS = ("preview", "staging", "production")


class InvalidTransition(Exception):
    pass


def check_transition(current: str, target: DeployStatus) -> None:
    if DeployStatus(current) is target:
        return
    if target not in VALID_TRANSITIONS[DeployStatus(current)]:
        raise InvalidTransition(f"{current} → {target.value} is not allowed")


class DeployTarget(SQLModel, table=True):
    __tablename__ = "sitehost_targets"
    __table_args__ = (UniqueConstraint("project_id", "env", name="uq_sitehost_target_project_env"),)

    id: str = Field(default_factory=new_id, primary_key=True)
    owner_uid: str = Field(index=True)
    project_id: str = Field(index=True)
    env: str
    # Globally unique host label: <slug>.<sites domain>. Claimed on first
    # deploy and never reassigned to another owner.
    slug: str = Field(unique=True, index=True)
    # Display name of the project (the latest one given on a deploy).
    name: str = ""
    active_deployment_id: Optional[str] = Field(default=None, index=True)
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class Deployment(SQLModel, table=True):
    __tablename__ = "sitehost_deployments"
    # one deployment per (owner, idempotency key); NULL keys are unconstrained
    __table_args__ = (UniqueConstraint("owner_uid", "idempotency_key", name="uq_sitehost_idempotency"),)

    id: str = Field(default_factory=new_id, primary_key=True)
    target_id: str = Field(index=True)
    owner_uid: str = Field(index=True)
    project_id: str = Field(index=True)
    env: str
    status: str = Field(default=DeployStatus.QUEUED.value, index=True)
    # Which pipeline stage is running / last ran: validate, scan, build,
    # package, verify, release.
    stage: Optional[str] = None
    framework: Optional[str] = None
    mode: Optional[str] = None  # static | build | runtime
    commit: Optional[str] = None
    file_count: int = 0
    total_bytes: int = 0
    source_sha256: str = ""
    artifact_sha256: Optional[str] = None
    idempotency_key: Optional[str] = Field(default=None, index=True)
    cancel_requested: bool = False
    error_code: Optional[str] = None
    error_message: Optional[str] = None
    created_at: datetime = Field(default_factory=utcnow, index=True)
    started_at: Optional[datetime] = None
    finished_at: Optional[datetime] = None
    live_at: Optional[datetime] = None
    # Durable queue (worker.py): which worker holds the job and until when.
    # A worker renews its lease while it works; an expired lease means the
    # worker died and the job is reaped.
    lease_owner: Optional[str] = Field(default=None, index=True)
    lease_until: Optional[datetime] = None
    attempts: int = 0


class DeployLog(SQLModel, table=True):
    __tablename__ = "sitehost_logs"
    __table_args__ = (UniqueConstraint("deployment_id", "seq", name="uq_sitehost_log_seq"),)

    id: Optional[int] = Field(default=None, primary_key=True)
    deployment_id: str = Field(index=True)
    seq: int = Field(index=True)
    ts: datetime = Field(default_factory=utcnow)
    stream: str = "system"  # system | build | verify
    line: str = ""


def iso(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    if dt.tzinfo is None:  # SQLite returns naive datetimes; they are UTC
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.isoformat().replace("+00:00", "Z")


class DomainStatus(str, Enum):
    PENDING = "PENDING"  # added; waiting for the ownership TXT record
    ACTIVE = "ACTIVE"    # ownership proven; served from the target's live release


class CustomDomain(SQLModel, table=True):
    """A domain the owner connected to one of their targets (normally production).

    Ownership is proven with a TXT record holding `token`; only then is the
    host served. A host name belongs to at most one target, platform-wide.
    """

    __tablename__ = "sitehost_domains"

    id: str = Field(default_factory=new_id, primary_key=True)
    owner_uid: str = Field(index=True)
    project_id: str = Field(index=True)
    env: str = "production"
    hostname: str = Field(unique=True, index=True)
    token: str = Field(default_factory=lambda: new_id()[:24])
    status: str = Field(default=DomainStatus.PENDING.value, index=True)
    ownership_ok: bool = False
    routing_ok: bool = False
    last_error: Optional[str] = None
    last_checked_at: Optional[datetime] = None
    verified_at: Optional[datetime] = None
    created_at: datetime = Field(default_factory=utcnow)



class ProjectSettings(SQLModel, table=True):
    """Build configuration a project's owner sets; overrides what detect() guessed."""

    __tablename__ = "sitehost_project_settings"
    __table_args__ = (UniqueConstraint("owner_uid", "project_id", name="uq_sitehost_settings_project"),)

    id: Optional[int] = Field(default=None, primary_key=True)
    owner_uid: str = Field(index=True)
    project_id: str = Field(index=True)
    root_dir: str = ""            # sub-folder the app lives in ("" = auto-detect)
    install_command: str = ""     # e.g. "npm ci" ("" = automatic)
    build_command: str = ""       # e.g. "npm run build:prod" ("" = automatic)
    output_dir: str = ""          # e.g. "dist" ("" = automatic)
    updated_at: datetime = Field(default_factory=utcnow)


class EnvVar(SQLModel, table=True):
    """An environment variable for a project's builds. The value is always encrypted (vault.py)."""

    __tablename__ = "sitehost_env_vars"
    __table_args__ = (UniqueConstraint("owner_uid", "project_id", "env", "key", name="uq_sitehost_env_key"),)

    id: Optional[int] = Field(default=None, primary_key=True)
    owner_uid: str = Field(index=True)
    project_id: str = Field(index=True)
    env: str = "all"              # preview | staging | production | all
    key: str
    value_enc: str
    secret: bool = True           # secret: never shown again, and must not appear in the published site
    updated_at: datetime = Field(default_factory=utcnow)


class ProviderAccount(SQLModel, table=True):
    """A connected provider (Cloudflare DNS, GitHub) with its encrypted token."""

    __tablename__ = "sitehost_provider_accounts"

    id: str = Field(default_factory=new_id, primary_key=True)
    owner_uid: str = Field(index=True)
    provider: str                 # cloudflare | github
    label: str = ""
    token_enc: str
    created_at: datetime = Field(default_factory=utcnow)


class GitLink(SQLModel, table=True):
    """A project connected to a Git repository: push → deploy."""

    __tablename__ = "sitehost_git_links"
    __table_args__ = (UniqueConstraint("owner_uid", "project_id", name="uq_sitehost_git_project"),)

    id: str = Field(default_factory=new_id, primary_key=True)
    owner_uid: str = Field(index=True)
    project_id: str = Field(index=True)
    project_name: str = ""
    repo: str                     # owner/name
    subdir: str = ""
    production_branch: str = "main"
    preview_branches: bool = True  # pushes to other branches deploy to preview
    account_id: Optional[str] = None  # GitHub token for private repos
    hook_secret_enc: str = ""
    last_commit: Optional[str] = None
    created_at: datetime = Field(default_factory=utcnow)


class HealthCheck(SQLModel, table=True):
    """One availability probe of a target's live release."""

    __tablename__ = "sitehost_health_checks"

    id: Optional[int] = Field(default=None, primary_key=True)
    target_id: str = Field(index=True)
    ok: bool
    status_code: Optional[int] = None
    ms: int = 0
    error: Optional[str] = None
    checked_at: datetime = Field(default_factory=utcnow, index=True)


class UsageDay(SQLModel, table=True):
    """Requests and bytes served per target per UTC day (cost visibility)."""

    __tablename__ = "sitehost_usage"
    __table_args__ = (UniqueConstraint("target_id", "day", name="uq_sitehost_usage_day"),)

    id: Optional[int] = Field(default=None, primary_key=True)
    target_id: str = Field(index=True)
    day: str = Field(index=True)  # YYYY-MM-DD (UTC)
    requests: int = 0
    bytes: int = 0


def migrate(engine) -> list[str]:
    """Add columns that newer versions of these tables have (SQLite / Postgres).

    create_all() creates missing tables but never alters existing ones, so a
    database made by an older version gets its new columns here. Additive only.
    """
    from sqlalchemy import inspect, text

    added = []
    wanted = {"sitehost_deployments": {"lease_owner": "VARCHAR", "lease_until": "TIMESTAMP", "attempts": "INTEGER NOT NULL DEFAULT 0"}}
    insp = inspect(engine)
    for table, cols in wanted.items():
        if not insp.has_table(table):
            continue
        have = {c["name"] for c in insp.get_columns(table)}
        for name, ddl in cols.items():
            if name not in have:
                with engine.begin() as conn:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}"))
                added.append(f"{table}.{name}")
    return added
