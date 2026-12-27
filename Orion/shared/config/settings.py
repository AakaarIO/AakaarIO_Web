"""Typed runtime configuration shared by both API services and the workers.

Everything is read from the environment (or a local `.env`) so the same image
can run as the CRM API, the Data Belt API, or a Celery worker with nothing but
env differences between them.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_DEV_JWT_SECRETS = {"dev-only-insecure-secret-change-me", "change-me", "secret", ""}
_DEV_VAULT_KEY = "eQzg7ttQQ8EEbu08agv8NrY+m00EWOnJnkCBiM2+RSw="


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="ORION_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Unset means production (security review F14): a deployment that forgot to
    # say what it is gets the strict checks, not the development defaults.
    # Local development sets ORION_ENVIRONMENT=local (see .env.example).
    environment: Literal["local", "test", "staging", "production"] = "production"
    debug: bool = False

    # ── database ──────────────────────────────────────────────────────────
    # asyncpg driver URL, e.g. postgresql+asyncpg://user:pass@host:5432/orion
    database_url: str = "postgresql+asyncpg://orion:orion_local@localhost:5432/orion"
    db_pool_size: int = 10
    db_max_overflow: int = 5
    db_echo: bool = False

    # ── queue ─────────────────────────────────────────────────────────────
    redis_url: str = "redis://localhost:6379/0"
    celery_task_always_eager: bool = False

    # ── object storage ────────────────────────────────────────────────────
    # MinIO locally; the same keys point at S3 in deployed environments.
    s3_endpoint_url: str | None = "http://localhost:9000"
    s3_access_key: str = "orion"
    s3_secret_key: SecretStr = SecretStr("orion_local_secret")
    s3_bucket: str = "orion-lakehouse"
    s3_region: str = "us-east-1"
    s3_use_ssl: bool = False

    # ── credential vault ─────────────────────────────────────────────────
    # Base64-encoded 32-byte AES-256 master key, used to wrap the per-secret
    # data-encryption-key in shared/security/vault.py's envelope scheme. The
    # dev default below is fixed (not random-per-boot) only so local
    # decrypt-after-restart keeps working without a persisted key store;
    # every deployed environment must override this with its own KMS-backed
    # key, and `LocalMasterKeyProvider` is documented as dev-only for
    # exactly this reason.
    vault_master_key: SecretStr = SecretStr("eQzg7ttQQ8EEbu08agv8NrY+m00EWOnJnkCBiM2+RSw=")

    # ── lakehouse (Phase 6) ──────────────────────────────────────────────
    # Base URI under which every Bronze/Silver/Gold Delta table is written.
    # A local filesystem path in dev/test (deltalake handles it directly,
    # no server); an `s3://<bucket>/...` URI in deployed environments,
    # using the same `s3_*` credentials above.
    lakehouse_base_uri: str = "./data/lakehouse"
    # dbt projects an operator provisioned, as <root>/<workspace id>/<project>.
    # Unset: dbt transforms are refused (security review F1b).
    dbt_projects_root: str | None = None
    # CSV files a workspace uploaded, as <root>/<workspace id>/<file> (F3).
    csv_imports_root: str = "./data/csv-imports"
    # Outbound requests to private/loopback/link-local addresses (F4). Only
    # for local development against a local Postgres/MinIO — never production.
    allow_private_egress: bool = False

    # ── warehouse (Phase 6) ──────────────────────────────────────────────
    # The ClickHouse adapter is the production target; unset host means no
    # live server is configured, matching how `test_database_url` unset
    # means the Postgres integration suite skips.
    clickhouse_host: str | None = None
    clickhouse_port: int = 8123
    clickhouse_user: str = "default"
    clickhouse_password: SecretStr = SecretStr("")
    clickhouse_database: str = "orion"
    clickhouse_secure: bool = False
    # ClickHouse isn't tenant-isolated yet (security review F5): it is used only
    # when this says the deployment serves a single workspace.
    clickhouse_single_tenant: bool = False

    # ── streaming / CDC (Phase 8) ────────────────────────────────────────
    # Base directory for the file-backed broker (dev/test/local); unset ->
    # a sibling of the lakehouse directory. `kafka_bootstrap_servers` unset
    # means no live Kafka cluster is configured, matching how unset
    # `clickhouse_host`/`test_database_url` mean "use the embedded/no
    # infra path" elsewhere in this project.
    streaming_base_uri: str = "./data/streaming"
    kafka_bootstrap_servers: str | None = None
    cdc_max_retry_attempts: int = 3
    cdc_consumer_group: str = "orion-streaming-consumer"

    # ── third-party OAuth integrations (Phase 9) ─────────────────────────
    # Unset -> `/api/v1/integrations/hubspot/authorize` returns a 503
    # rather than a URL built from an empty client_id. A real deployment
    # registers a HubSpot app and sets these two.
    hubspot_client_id: str | None = None
    hubspot_client_secret: SecretStr = SecretStr("")
    # Google Calendar + Meet for the CRM calendar (the AakaarIO Google OAuth
    # client). Unset -> the calendar works, but without Google sync or Meet.
    google_client_id: str | None = None
    google_client_secret: SecretStr = SecretStr("")
    # Zoom meetings for Sync-up (a Zoom "General app" with OAuth, scopes
    # meeting:write:meeting meeting:read:meeting meeting:delete:meeting
    # user:read:user). Unset -> Sync-up offers Google Meet and pasted links only.
    zoom_client_id: str | None = None
    zoom_client_secret: SecretStr = SecretStr("")
    # ORION's GitHub App (docs/GITHUB_SETUP.md), for bug reports that become
    # issues. Unset -> the GitHub page says it isn't set up.
    github_app_slug: str | None = None
    github_client_id: str | None = None
    github_client_secret: SecretStr = SecretStr("")
    github_private_key: SecretStr = SecretStr("")  # PEM; "\\n" for line breaks is fine
    github_webhook_secret: SecretStr = SecretStr("")
    github_api_url: str = "https://api.github.com"
    github_web_url: str = "https://github.com"

    # ── Nova, the AI assistant (docs/NOVA_SETUP.md) ──────────────────────
    # A Google Gemini key. Unset -> Nova says it isn't set up.
    gemini_api_key: SecretStr = SecretStr("")
    # Other models for a kind of work, as JSON: {"analysis.answer": ["gemini-4-hydrogen"]}.
    # The kinds are in apps/crm_api/services/nova_models.py.
    nova_models: dict[str, list[str]] = {}
    gemini_api_url: str = "https://generativelanguage.googleapis.com/v1beta"
    # An OpenAI key, for the GPT models (shared/integrations/openai_responses.py).
    openai_api_key: SecretStr = SecretStr("")
    openai_api_url: str = "https://api.openai.com/v1"
    # A Sarvam key, for Sarvam 105B and the open-weight models Sarvam serves. Its
    # API speaks the same Responses dialect, so it shares that integration.
    sarvam_api_key: SecretStr = SecretStr("")
    sarvam_api_url: str = "https://api.sarvam.ai/v2"
    # Whose models Nova uses: "sarvam", "openai", "google", or "auto" (Sarvam when
    # its key is set, then OpenAI, otherwise Google).
    nova_provider: str = "auto"

    # ── automations ──────────────────────────────────────────────────────
    # Run schedules and waits inside the CRM API instead of Celery. For one local
    # server only; deployed environments have the worker and beat.
    automation_ticker: bool = False
    # Mail for the "Send Email" step. Unset -> the step says email isn't set up.
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_password: SecretStr = SecretStr("")
    smtp_from: str | None = None
    # Preferred: hand every email to AakaarIO, which sends it with its own mail
    # account (POST /api/v1/app/orion/mail). The SMTP settings above are only
    # used when this isn't set.
    aakaario_mail_url: str | None = None
    aakaario_mail_secret: SecretStr = SecretStr("")

    # ── monitoring (Phase 9) ─────────────────────────────────────────────
    # Unset -> a worker process does not start a standalone metrics HTTP
    # server (both API processes always expose `/metrics` regardless,
    # since that's a normal FastAPI route, not a separate server).
    worker_metrics_port: int | None = None

    # ── http ──────────────────────────────────────────────────────────────
    # Browser origins allowed to call the APIs directly. The Next.js dev
    # server is the only local caller; deployed environments list their own.
    cors_origins: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]

    # ── kaggle ────────────────────────────────────────────────────────────
    # Deployment-wide fallback for KAGGLE data sources that do not carry their
    # own credential. Get a token from kaggle.com -> Settings -> Create New
    # Token; it downloads a kaggle.json holding exactly these two values.
    kaggle_username: str | None = None
    kaggle_key: SecretStr | None = None

    # ── tests ─────────────────────────────────────────────────────────────
    # A disposable database for the integration suite. Read from .env so the
    # credential never has to be exported by hand. Unset -> those tests skip.
    test_database_url: str | None = None

    # ── auth ──────────────────────────────────────────────────────────────
    # Overridden in every deployed environment; the default exists so local
    # boots and tests do not require a secret to be provisioned first.
    jwt_secret: SecretStr = SecretStr("dev-only-insecure-secret-change-me")
    jwt_algorithm: str = "HS256"
    access_token_ttl_seconds: int = 3600
    refresh_token_ttl_seconds: int = 60 * 60 * 24 * 14  # 14 days

    # ── AakaarIO integration (Agent 6) ──────────────────────────────────
    # Ed25519 PUBLIC key (PEM) that verifies AakaarIO's SSO hand-off tokens.
    # Orion never holds the private half, so it cannot mint AakaarIO logins.
    aakaario_sso_public_key: str | None = None
    # The internal workspace AakaarIO's own customer events land in (§5.2).
    aakaario_workspace_id: str | None = None
    # Only accounts on these AakaarIO plans may enter Orion through SSO.
    aakaario_crm_plans: list[str] = ["orion_trial", "orion_basic", "orion_pro", "premium"]
    # Where the AakaarIO app lives (the CRM's "back to builder" link).
    aakaario_app_url: str = "http://localhost:8080"
    # Where ORION's web app lives, for links in notification emails. Unset:
    # the AakaarIO address + "/crm", the same as invitation links.
    orion_web_url: str | None = None

    # ── hardening ────────────────────────────────────────────────────────
    # Open self-registration lets anyone holding a workspace id join that
    # workspace. Accounts come from SSO or an admin; off outside local/test
    # unless explicitly enabled.
    allow_open_registration: bool | None = None
    # Bearer token required on /metrics when set (scrapers send it). Unset in
    # production -> /metrics is not served on the public app port at all.
    metrics_token: SecretStr | None = None
    login_rate_limit_per_minute: int = 10
    login_max_failures: int = 10
    login_lockout_seconds: int = 900
    # Password sign-in needs a 6-digit code emailed to the person as well.
    # Unset = on everywhere except the automated tests.
    login_email_code: bool | None = None
    login_code_ttl_seconds: int = 600
    login_code_max_attempts: int = 5
    login_code_resend_seconds: int = 30
    login_code_max_sends: int = 5  # per email, per login_lockout_seconds
    # Company page: AI cost estimate. US$ per 1M tokens (input, output) by model
    # name prefix; set ORION_AI_PRICES to your real prices. And $ -> ₹.
    ai_prices: dict[str, tuple[float, float]] = {
        "gemini-3.1-flash-lite": (0.10, 0.40),
        "gemini-3.5-flash-lite": (0.10, 0.40),
        "gemini-3.6-flash": (0.30, 2.50),
        "gemini-4": (1.25, 10.00),
        "gemini": (0.30, 2.50),
        # Sarvam 105B: Rs 10 in / Rs 25 out per million (26 Dec 2026, introductory),
        # written in dollars at the rate below. Thinking is billed as output.
        "sarvam-105b": (10 / 85, 25 / 85),
        # OpenAI: no published price is assumed. Set ORION_AI_PRICES, e.g.
        # {"gpt-6-luna": [IN, OUT]}, for the estimate to count them.
    }
    usd_to_inr: float = 85.0
    # Ingest edge (§5.2): bounded batches only.
    ingest_max_events: int = 500
    ingest_max_bytes: int = 1_000_000

    @property
    def email_code_required(self) -> bool:
        if self.login_email_code is not None:
            return self.login_email_code
        return self.environment != "test"

    @property
    def open_registration(self) -> bool:
        if self.allow_open_registration is not None:
            return self.allow_open_registration
        return self.environment in ("local", "test")

    @model_validator(mode="after")
    def _refuse_dev_secrets_outside_local(self) -> Settings:
        """The dev defaults are public (they are in this file). Deployed
        environments must override every one of them, or the process refuses
        to start instead of running with a forgeable JWT key or a known
        vault master key."""
        if self.environment not in ("staging", "production"):
            return self
        problems = []
        if (
            self.jwt_secret.get_secret_value() in _DEV_JWT_SECRETS
            or len(self.jwt_secret.get_secret_value()) < 32
        ):
            problems.append("ORION_JWT_SECRET")
        if self.vault_master_key.get_secret_value() == _DEV_VAULT_KEY:
            problems.append("ORION_VAULT_MASTER_KEY")
        if self.s3_secret_key.get_secret_value() == "orion_local_secret":
            problems.append("ORION_S3_SECRET_KEY")
        if "orion_local" in self.database_url:
            problems.append("ORION_DATABASE_URL (dev password)")
        if self.celery_task_always_eager:
            problems.append("ORION_CELERY_TASK_ALWAYS_EAGER")
        if not self.redis_url:
            # single-use tokens and login lockout must hold across replicas (F11)
            problems.append("ORION_REDIS_URL (required)")
        if self.allow_private_egress:
            problems.append("ORION_ALLOW_PRIVATE_EGRESS (must be off)")
        if problems:
            raise ValueError(
                f"refusing to start in {self.environment} with development defaults: "
                + ", ".join(problems)
            )
        return self

    @field_validator("database_url")
    @classmethod
    def _require_async_driver(cls, value: str) -> str:
        # A sync driver here fails later inside the request path with a much
        # more confusing error, so reject it at construction time.
        if not value.startswith("postgresql+asyncpg://"):
            raise ValueError("database_url must use the postgresql+asyncpg:// driver")
        return value

    @property
    def is_production(self) -> bool:
        return self.environment == "production"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Process-wide settings singleton.

    Cached so that importing modules can call this at request time without
    re-reading the environment on every call. Tests clear the cache via
    `get_settings.cache_clear()`.
    """
    return Settings()


__all__ = ["Settings", "get_settings"]
