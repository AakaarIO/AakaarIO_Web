# app/maintenance/models.py
#
# Maintenance IO — persistence.
#
#   MaintProject      a monitored application (AakaarIO-deployed or external)
#   MaintMember       who may see / act on it, with a role
#   MaintComponent    one monitoring component: type, config, schedule, lease
#   MaintCheck        one executed check and its evidence
#   MaintIncident     a deduplicated problem, its lifecycle and diagnosis
#   MaintEvent        an incident's timeline (append-only)
#   MaintRepair       a proposed / approved / executed repair and its verification
#   MaintChannel      a notification channel (email, Slack, webhook)
#   MaintNotice       in-app notifications and delivery records
#   MaintSignal       aggregated telemetry from the browser SDK / commerce events
#   MaintActivity     the project's audit log (append-only)
#   MaintSeo*         the SEO module (seo.py): config, schedules, rules,
#                     audits (+ crawled pages), findings
#
# Secrets (API credentials, webhook URLs, commerce tokens) are stored sealed
# (app/sitehost/vault.py) — never in plain config JSON.

from __future__ import annotations

from datetime import datetime
from typing import Optional

from sqlalchemy import JSON, Column
from sqlmodel import Field, SQLModel, UniqueConstraint

from app.sitehost.models import new_id, utcnow, iso  # noqa: F401 — shared helpers

ROLES = ("viewer", "developer", "admin", "owner")
PROJECT_TYPES = ("ecommerce", "saas", "business", "api", "fullstack", "custom")
ENVIRONMENTS = ("production", "staging", "preview", "development")
SEVERITIES = ("info", "warning", "critical")
INCIDENT_STATES = ("open", "investigating", "awaiting_approval", "fix_in_progress", "verifying", "resolved", "reopened")
REPAIR_STATES = ("proposed", "approved", "executing", "verifying", "succeeded", "failed", "rejected", "rolled_back")


class MaintProject(SQLModel, table=True):
    __tablename__ = "maint_projects"

    id: str = Field(default_factory=new_id, primary_key=True)
    owner_uid: str = Field(index=True)
    name: str
    description: str = ""
    url: str = ""
    environment: str = "production"
    project_type: str = "custom"
    framework: str = ""
    hosting: str = ""
    source: str = "external"          # external | deployer
    site_project_id: Optional[str] = Field(default=None, index=True)  # Deployer.io (Site Host) project
    verified: bool = False            # ownership proven (or deployed by its owner through Deployer.io)
    verify_token: str = Field(default_factory=lambda: new_id()[:24])
    ingest_key: str = Field(default_factory=lambda: "mio_" + new_id(), index=True)  # browser SDK / events
    policy: dict = Field(default_factory=dict, sa_column=Column(JSON))  # automation policy
    alerting: dict = Field(default_factory=dict, sa_column=Column(JSON))  # quiet hours, escalation
    paused_until: Optional[datetime] = None  # maintenance window (project-wide)
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class MaintMember(SQLModel, table=True):
    __tablename__ = "maint_members"
    __table_args__ = (UniqueConstraint("project_id", "email", name="uq_maint_member"),)

    id: Optional[int] = Field(default=None, primary_key=True)
    project_id: str = Field(index=True)
    email: str = Field(index=True)    # lower-case; a member is identified by the email in their sign-in
    uid: Optional[str] = Field(default=None, index=True)
    role: str = "viewer"
    added_by: str = ""
    created_at: datetime = Field(default_factory=utcnow)


class MaintComponent(SQLModel, table=True):
    __tablename__ = "maint_components"

    id: str = Field(default_factory=new_id, primary_key=True)
    project_id: str = Field(index=True)
    kind: str                         # registry key: uptime, api, ssl, security, performance, frontend, deployment, commerce
    name: str = ""
    config: dict = Field(default_factory=dict, sa_column=Column(JSON))
    secret_enc: str = ""              # sealed credentials for the component (header token, store keys)
    enabled: bool = True
    interval_s: int = 300
    status: str = "pending"           # pending | passing | failing | error | paused | unsupported
    status_detail: str = ""
    last_checked_at: Optional[datetime] = None
    next_run_at: Optional[datetime] = Field(default=None, index=True)
    consecutive_failures: int = 0
    consecutive_successes: int = 0
    job_errors: int = 0               # our own execution errors (dead-letter after several)
    lease_owner: Optional[str] = None
    lease_until: Optional[datetime] = None
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class MaintCheck(SQLModel, table=True):
    __tablename__ = "maint_checks"

    id: Optional[int] = Field(default=None, primary_key=True)
    project_id: str = Field(index=True)
    component_id: str = Field(index=True)
    ok: bool
    status_code: Optional[int] = None
    latency_ms: Optional[int] = None
    summary: str = ""
    evidence: dict = Field(default_factory=dict, sa_column=Column(JSON))
    findings: list = Field(default_factory=list, sa_column=Column(JSON))  # [{key, severity, title, detail, category}]
    attempts: int = 1
    checked_at: datetime = Field(default_factory=utcnow, index=True)


class MaintIncident(SQLModel, table=True):
    __tablename__ = "maint_incidents"

    id: str = Field(default_factory=new_id, primary_key=True)
    project_id: str = Field(index=True)
    component_id: Optional[str] = Field(default=None, index=True)
    dedupe_key: str = Field(index=True)
    category: str = "availability"    # availability | api | performance | security | frontend | deployment | commerce
    title: str
    severity: str = "warning"
    status: str = Field(default="open", index=True)
    environment: str = "production"
    impact: str = ""
    affected: str = ""                # endpoint, route, product …
    detail: str = ""                  # the latest finding's explanation (numbers, thresholds, errors)
    occurrences: int = 1
    first_seen: datetime = Field(default_factory=utcnow)
    last_seen: datetime = Field(default_factory=utcnow)
    resolved_at: Optional[datetime] = None
    related_deployment: Optional[str] = None
    diagnosis: dict = Field(default_factory=dict, sa_column=Column(JSON))
    assignee: Optional[str] = None
    notified: dict = Field(default_factory=dict, sa_column=Column(JSON))  # what was announced (dedupe / escalation)


class MaintEvent(SQLModel, table=True):
    __tablename__ = "maint_events"

    id: Optional[int] = Field(default=None, primary_key=True)
    incident_id: str = Field(index=True)
    kind: str                         # detected | observed | severity | diagnosis | repair | verification | status | note | notified
    text: str
    data: dict = Field(default_factory=dict, sa_column=Column(JSON))
    actor: str = "system"
    at: datetime = Field(default_factory=utcnow, index=True)


class MaintRepair(SQLModel, table=True):
    __tablename__ = "maint_repairs"

    id: str = Field(default_factory=new_id, primary_key=True)
    project_id: str = Field(index=True)
    incident_id: Optional[str] = Field(default=None, index=True)
    action: str                       # registry key (repair.ACTIONS)
    title: str
    params: dict = Field(default_factory=dict, sa_column=Column(JSON))
    plan: dict = Field(default_factory=dict, sa_column=Column(JSON))  # changes, risk, side effects, rollback, verification
    risk: str = "low"
    required_role: str = "admin"
    requires_approval: bool = True
    status: str = Field(default="proposed", index=True)
    proposed_by: str = "system"
    approved_by: Optional[str] = None
    approved_at: Optional[datetime] = None
    executed_by: Optional[str] = None
    result: dict = Field(default_factory=dict, sa_column=Column(JSON))
    created_at: datetime = Field(default_factory=utcnow)
    finished_at: Optional[datetime] = None


class MaintChannel(SQLModel, table=True):
    __tablename__ = "maint_channels"

    id: str = Field(default_factory=new_id, primary_key=True)
    project_id: str = Field(index=True)
    kind: str                         # email | slack | webhook
    label: str = ""
    recipients: list = Field(default_factory=list, sa_column=Column(JSON))  # member emails (email channel)
    target_enc: str = ""              # sealed webhook URL
    secret_enc: str = ""              # sealed HMAC secret (generic webhook)
    min_severity: str = "warning"
    enabled: bool = True
    created_at: datetime = Field(default_factory=utcnow)


class MaintNotice(SQLModel, table=True):
    """An in-app notification for one member, or a delivery record for a channel."""

    __tablename__ = "maint_notices"

    id: Optional[int] = Field(default=None, primary_key=True)
    project_id: str = Field(index=True)
    incident_id: Optional[str] = Field(default=None, index=True)
    channel: str = "in_app"           # in_app | email | slack | webhook
    recipient: str = ""               # email (in-app / email) or channel label
    event: str = ""                   # opened | escalated | awaiting_approval | repair | resolved | reminder | commerce
    title: str = ""
    body: str = ""
    severity: str = "warning"
    status: str = "sent"              # sent | failed | skipped
    detail: str = ""
    read: bool = False
    at: datetime = Field(default_factory=utcnow, index=True)


class MaintSignal(SQLModel, table=True):
    """Aggregated telemetry: one row per fingerprint per project (browser SDK, commerce events)."""

    __tablename__ = "maint_signals"
    __table_args__ = (UniqueConstraint("project_id", "fingerprint", name="uq_maint_signal"),)

    id: Optional[int] = Field(default=None, primary_key=True)
    project_id: str = Field(index=True)
    fingerprint: str
    kind: str                         # js_error | resource_error | request_failed | vital | order_failed | payment_failed | checkout_error | order_ok
    message: str = ""
    route: str = ""
    release: str = ""
    count: int = 0
    window_count: int = 0             # since the last evaluation
    value: Optional[float] = None     # vitals: last value
    first_seen: datetime = Field(default_factory=utcnow)
    last_seen: datetime = Field(default_factory=utcnow, index=True)


class MaintActivity(SQLModel, table=True):
    __tablename__ = "maint_activity"

    id: Optional[int] = Field(default=None, primary_key=True)
    project_id: str = Field(index=True)
    kind: str
    text: str
    actor: str = "system"
    data: dict = Field(default_factory=dict, sa_column=Column(JSON))
    at: datetime = Field(default_factory=utcnow, index=True)


class MaintUsage(SQLModel, table=True):
    """API usage, aggregated per minute × provider × model × agent × environment.

    Fed by usage events your applications send (usage.ingest). `cost_reported`
    is what the caller / provider stated; `cost_estimated` is computed from the
    project's price table — they're kept apart and never mixed silently.
    Latency is kept as a histogram (LATENCY_BUCKETS) for p50 / p95 / p99.
    """

    __tablename__ = "maint_usage"
    __table_args__ = (UniqueConstraint("project_id", "minute", "provider", "model", "agent", "env", name="uq_maint_usage_bucket"),)

    id: Optional[int] = Field(default=None, primary_key=True)
    project_id: str = Field(index=True)
    minute: datetime = Field(index=True)  # UTC, truncated to the minute
    provider: str = ""
    model: str = ""
    agent: str = ""
    env: str = ""
    requests: int = 0
    errors_4xx: int = 0
    errors_5xx: int = 0
    rate_limited: int = 0
    timeouts: int = 0
    retries: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    cached_tokens: int = 0
    cost_reported: float = 0.0
    cost_estimated: float = 0.0
    unpriced_requests: int = 0  # AI calls with tokens but no price known
    latency_sum: int = 0
    latency_hist: list = Field(default_factory=list, sa_column=Column(JSON))


class MaintAnalysis(SQLModel, table=True):
    """A website / application analysis and the maintenance blueprint built from it."""

    __tablename__ = "maint_analyses"

    id: Optional[int] = Field(default=None, primary_key=True)
    project_id: str = Field(index=True)
    result: dict = Field(default_factory=dict, sa_column=Column(JSON))
    created_by: str = ""
    created_at: datetime = Field(default_factory=utcnow, index=True)


class MaintPrefs(SQLModel, table=True):
    """Per-project preferences: dashboard layout, budgets, cost rates, reports."""

    __tablename__ = "maint_prefs"

    project_id: str = Field(primary_key=True)
    dashboard: list = Field(default_factory=list, sa_column=Column(JSON))  # widget keys, in order
    budgets: dict = Field(default_factory=dict, sa_column=Column(JSON))  # api daily / monthly USD
    cost_rates: dict = Field(default_factory=dict, sa_column=Column(JSON))  # hosting unit prices (estimates)
    reports: dict = Field(default_factory=dict, sa_column=Column(JSON))  # weekly digest on/off, last sent
    updated_at: datetime = Field(default_factory=utcnow)


class MaintTask(SQLModel, table=True):
    """A Bolt / Remy engineering task: handoff → review → approach → attempts → gates.

    Two separate gates: Bolt's quality gate (the change itself: checks on a
    preview release) and Remy's health gate (did the live issue recover).
    """

    __tablename__ = "maint_tasks"
    __table_args__ = (UniqueConstraint("project_id", "idempotency_key", name="uq_maint_task_idem"),)

    id: str = Field(default_factory=new_id, primary_key=True)
    project_id: str = Field(index=True)
    incident_id: Optional[str] = Field(default=None, index=True)
    parent_task_id: Optional[str] = None  # a follow-up after Remy saw the issue persist
    idempotency_key: str
    title: str = ""
    status: str = Field(default="NEW", index=True)
    owner: str = "bolt"  # bolt | miso | user — who has to act next
    handoff: dict = Field(default_factory=dict, sa_column=Column(JSON))  # Remy's structured findings
    review: dict = Field(default_factory=dict, sa_column=Column(JSON))  # Bolt's independent review
    approach: dict = Field(default_factory=dict, sa_column=Column(JSON))  # Bolt's plan, as shown to the user
    attempts: list = Field(default_factory=list, sa_column=Column(JSON))  # implementation attempts + their checks
    retry_count: int = 0
    max_retries: int = 2
    failure_reason: str = ""
    approvals: list = Field(default_factory=list, sa_column=Column(JSON))  # {kind, by, at, decision}
    quality_gate: dict = Field(default_factory=dict, sa_column=Column(JSON))  # Bolt: passed / failed + checks
    health_gate: dict = Field(default_factory=dict, sa_column=Column(JSON))  # Remy: pending / recovered / still_failing
    final_report: dict = Field(default_factory=dict, sa_column=Column(JSON))
    transitions: list = Field(default_factory=list, sa_column=Column(JSON))  # audit: {from, to, by, at, why}
    lease_until: Optional[datetime] = None  # a worker is running a step (no duplicate runs)
    created_by: str = ""
    created_at: datetime = Field(default_factory=utcnow, index=True)
    updated_at: datetime = Field(default_factory=utcnow)


class MaintTaskMessage(SQLModel, table=True):
    """What Bolt, Remy (and the user) said on a task — one thread, deduplicated."""

    __tablename__ = "maint_task_messages"
    __table_args__ = (UniqueConstraint("task_id", "dedupe_key", name="uq_maint_task_msg"),)

    id: Optional[int] = Field(default=None, primary_key=True)
    task_id: str = Field(index=True)
    project_id: str = Field(index=True)
    agent: str  # bolt | miso | user | system
    kind: str = "update"  # finding | plan | question | update | result | health
    text: str
    data: dict = Field(default_factory=dict, sa_column=Column(JSON))
    dedupe_key: str
    at: datetime = Field(default_factory=utcnow, index=True)



# ── SEO (app/maintenance/seo.py) ────────────────────────────────────────────
SEO_FINDING_STATES = ("open", "deferred", "dismissed", "resolved")
SEO_AUDIT_STATES = ("queued", "running", "succeeded", "partial", "failed", "skipped")


class MaintSeoConfig(SQLModel, table=True):
    """A project's SEO settings: what to crawl, limits, and budgets (enforced server-side)."""

    __tablename__ = "maint_seo_configs"

    project_id: str = Field(primary_key=True)
    enabled: bool = True
    start_path: str = "/"
    include_paths: list = Field(default_factory=list, sa_column=Column(JSON))  # path prefixes; empty = whole site
    exclude_paths: list = Field(default_factory=list, sa_column=Column(JSON))
    max_pages: int = 25
    max_depth: int = 3
    timeout_s: int = 120              # whole audit
    respect_robots: bool = True
    budget: dict = Field(default_factory=dict, sa_column=Column(JSON))  # audits_per_day, pages_per_month, ai_credits_per_month
    rules: dict = Field(default_factory=dict, sa_column=Column(JSON))   # triggers + thresholds (seo.DEFAULT_RULES)
    state: dict = Field(default_factory=dict, sa_column=Column(JSON))   # trigger bookkeeping (last release seen …)
    updated_by: str = ""
    updated_at: datetime = Field(default_factory=utcnow)


class MaintSeoSchedule(SQLModel, table=True):
    """A persistent audit schedule, evaluated in the project's timezone."""

    __tablename__ = "maint_seo_schedules"

    id: str = Field(default_factory=new_id, primary_key=True)
    project_id: str = Field(index=True)
    enabled: bool = True
    frequency: str = "weekly"         # daily | weekly | monthly | custom
    time_of_day: str = "03:00"        # HH:MM, local
    weekday: int = 0                  # weekly: 0 = Monday
    day_of_month: int = 1             # monthly: 1–28
    interval_hours: int = 24          # custom: every N hours (6–336)
    timezone: str = "UTC"             # IANA name
    window_minutes: int = 120         # a run may start this long after its slot; later = missed
    catch_up: bool = True             # missed → run once now (True) or skip (False)
    max_pages: Optional[int] = None   # overrides the config, never above it
    max_retries: int = 1
    next_run_at: Optional[datetime] = Field(default=None, index=True)  # UTC
    last_run_at: Optional[datetime] = None
    last_status: str = ""
    last_detail: str = ""
    lease_owner: Optional[str] = None
    lease_until: Optional[datetime] = None
    created_by: str = ""
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class MaintSeoAudit(SQLModel, table=True):
    """One audit execution: trigger, limits, job state, results and the comparison with its baseline."""

    __tablename__ = "maint_seo_audits"
    __table_args__ = (UniqueConstraint("project_id", "idempotency_key", name="uq_maint_seo_audit_idem"),)

    id: str = Field(default_factory=new_id, primary_key=True)
    project_id: str = Field(index=True)
    idempotency_key: str
    trigger: str = "manual"           # manual | schedule | deployment
    schedule_id: Optional[str] = None
    status: str = Field(default="queued", index=True)
    detail: str = ""                  # failure / skip reason
    attempts: int = 0
    max_retries: int = 0
    max_pages: int = 25
    pages_crawled: int = 0
    health: Optional[int] = None      # 0–100
    counts: dict = Field(default_factory=dict, sa_column=Column(JSON))   # by severity
    summary: dict = Field(default_factory=dict, sa_column=Column(JSON))  # site-level facts (robots, sitemap, https …)
    diff: dict = Field(default_factory=dict, sa_column=Column(JSON))     # vs baseline: new / resolved / persisting / health delta
    baseline_id: Optional[str] = None
    cost: dict = Field(default_factory=dict, sa_column=Column(JSON))     # requests, bytes, ms, ai_credits
    lease_until: Optional[datetime] = None
    created_by: str = "system"
    created_at: datetime = Field(default_factory=utcnow, index=True)
    started_at: Optional[datetime] = None
    finished_at: Optional[datetime] = None


class MaintSeoPage(SQLModel, table=True):
    """What one crawled page looked like in one audit (the evidence findings point to)."""

    __tablename__ = "maint_seo_pages"

    id: Optional[int] = Field(default=None, primary_key=True)
    audit_id: str = Field(index=True)
    url: str
    status: Optional[int] = None
    ms: int = 0
    data: dict = Field(default_factory=dict, sa_column=Column(JSON))  # title, description, canonical, headings, robots, og, schema …


class MaintSeoFinding(SQLModel, table=True):
    """An SEO issue, tracked across audits by fingerprint (rule + URL), with Miso's diagnosis."""

    __tablename__ = "maint_seo_findings"
    __table_args__ = (UniqueConstraint("project_id", "fingerprint", name="uq_maint_seo_finding"),)

    id: str = Field(default_factory=new_id, primary_key=True)
    project_id: str = Field(index=True)
    fingerprint: str
    rule: str                         # e.g. meta.title_missing
    category: str                     # metadata | links | indexability | sitemap | structured_data | social | content | mobile | performance | security
    severity: str = "warning"
    title: str
    url: str = ""                     # the page, or "" for site-wide
    evidence: dict = Field(default_factory=dict, sa_column=Column(JSON))
    how: str = "confirmed"            # confirmed | inferred
    diagnosis: dict = Field(default_factory=dict, sa_column=Column(JSON))  # Miso: root_cause, impact, fix, confidence
    status: str = Field(default="open", index=True)
    deferred_until: Optional[datetime] = None
    note: str = ""
    history: list = Field(default_factory=list, sa_column=Column(JSON))  # {at, by, from, to, why}
    first_audit_id: str = ""
    last_audit_id: str = ""
    first_seen: datetime = Field(default_factory=utcnow)
    last_seen: datetime = Field(default_factory=utcnow)
    resolved_at: Optional[datetime] = None
    regressions: int = 0
