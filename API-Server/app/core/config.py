"""Runtime configuration, read once from the environment (or API-Server/.env).

Everything that differs between a laptop and production lives here, so the
same image runs everywhere with only env differences. Values that would be
unsafe in production (a missing or weak SECRET_KEY, a SQLite database) are
refused at import time when ENVIRONMENT is staging/production rather than
discovered later under load.
"""

import logging
import secrets
from os import getenv
from os.path import dirname, join, normpath
from pathlib import Path

from dotenv import load_dotenv
from fastapi import Request
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded

log = logging.getLogger("aakaario.config")

ROOT_DIR: Path = Path(__file__).parent.parent.parent
load_dotenv(join(ROOT_DIR, '.env'))


def _env(name: str, default: str = "") -> str:
    """Env var with surrounding quotes stripped; '' when unset."""
    return (getenv(name) or default).strip().strip('"').strip("'")


def _env_list(name: str, default: list[str]) -> list[str]:
    raw = _env(name)
    if not raw:
        return default
    return [item.strip() for item in raw.split(",") if item.strip()]


def _env_int(name: str, default: int) -> int:
    raw = _env(name)
    return int(raw) if raw else default


ENVIRONMENT: str = _env("ENVIRONMENT", "local").lower()
IS_PRODUCTION: bool = ENVIRONMENT in ("staging", "production")


# ── secrets ────────────────────────────────────────────────────────────────
_PLACEHOLDER_SECRETS = {"", "none", "server-secret-key", "changeme", "secret"}


def _resolve_secret_key() -> str:
    """
    The JWT signing key. Previously `str(getenv('SECRET_KEY'))`, which turned
    an unset variable into the literal string "None" — a key anyone can guess,
    so anyone could mint a token for any account.
    """
    raw = _env("SECRET_KEY")
    weak = raw.lower() in _PLACEHOLDER_SECRETS or ('<' in raw and '>' in raw)
    if IS_PRODUCTION and (weak or len(raw) < 32):
        raise RuntimeError(
            "SECRET_KEY must be set to a random value of at least 32 characters in "
            f"{ENVIRONMENT}. Generate one with: python -c \"import secrets; print(secrets.token_urlsafe(48))\""
        )
    if weak:
        # Local only: an ephemeral key is safe (just logs everyone out on restart).
        log.warning("SECRET_KEY is unset or a placeholder; using an ephemeral random key")
        return secrets.token_urlsafe(48)
    return raw


SECRET_KEY: str = _resolve_secret_key()
JWT_HASH_ALGORITHM: str = "HS256"
JWT_ISSUER: str = "aakaario-api"
# Short-lived access tokens; a revoked/changed password invalidates older ones
# through User.token_version (see app/core/jwt_utilities.py).
ACCESS_TOKEN_TTL_MINUTES: int = _env_int("ACCESS_TOKEN_TTL_MINUTES", 60 * 12)

GEMINI_API_KEY: str = _env("GEMINI_API_KEY")

# Arix, the editor's frontend agent, runs on OpenRouter. The key stays on the
# server (never in the browser bundle — the UI is a static export, so any
# NEXT_PUBLIC_* value would ship to every visitor).
OPENROUTER_API_KEY: str = _env('OPENROUTER_API_KEY')
ARIX_MODEL: str = _env('ARIX_MODEL', 'cohere/north-mini-code:free')

# "Continue with Google" (OAuth 2.0 authorization-code flow). Create a Web
# OAuth client in Google Cloud Console and add GOOGLE_REDIRECT_URI to its
# "Authorized redirect URIs". FRONTEND_URL is where users land afterwards.
GOOGLE_CLIENT_ID: str = _env('GOOGLE_CLIENT_ID')
GOOGLE_CLIENT_SECRET: str = _env('GOOGLE_CLIENT_SECRET')
GOOGLE_REDIRECT_URI: str = _env('GOOGLE_REDIRECT_URI', 'http://localhost:8080/api/v1/app/user/auth/google/callback')
FRONTEND_URL: str = _env('FRONTEND_URL', 'http://localhost:8080').rstrip('/')

# Site Host engine (app/sitehost). Hosted sites are served on their own host
# names, <slug>.<SITEHOST_SITES_DOMAIN>, so untrusted site code runs on a
# different origin from the API and the app. In production use a domain that
# is NOT a subdomain of the app's own (a separate registrable domain), so
# cookies can never be shared with it.
SITEHOST_DATA_DIR: Path = Path(getenv('SITEHOST_DATA_DIR') or join(ROOT_DIR, 'Database', 'deployments'))
SITEHOST_SITES_DOMAIN: str = (getenv('SITEHOST_SITES_DOMAIN') or 'localhost').strip().lower().strip('.')
SITEHOST_SITES_SCHEME: str = (getenv('SITEHOST_SITES_SCHEME') or 'http').strip().lower()
SITEHOST_SITES_PORT: str = (getenv('SITEHOST_SITES_PORT') if getenv('SITEHOST_SITES_PORT') is not None else '8000').strip()
SITEHOST_MAX_FILES: int = int(getenv('SITEHOST_MAX_FILES') or 2000)
SITEHOST_MAX_FILE_MB: int = int(getenv('SITEHOST_MAX_FILE_MB') or 10)
SITEHOST_MAX_TOTAL_MB: int = int(getenv('SITEHOST_MAX_TOTAL_MB') or 50)
SITEHOST_KEEP_RELEASES: int = int(getenv('SITEHOST_KEEP_RELEASES') or 10)
# Running a project's build script runs ITS code with THIS server's privileges.
# There is no container sandbox yet, so builds are OFF unless explicitly
# enabled — only do that on a machine where the projects are your own.
SITEHOST_ALLOW_LOCAL_BUILDS: bool = (getenv('SITEHOST_ALLOW_LOCAL_BUILDS') or '').strip().lower() in ('1', 'true', 'yes')


# ── database ───────────────────────────────────────────────────────────────
def _resolve_database_uri() -> str:
    """
    Resolve DATABASE_URI, defaulting to a SQLite file under the project root.

    A relative sqlite path is resolved against ROOT_DIR rather than the current
    working directory, so `uvicorn app.cai:app` works from anywhere. An unset or
    placeholder value falls back to the default instead of crashing with
    "unable to open database file".
    """
    raw = _env('DATABASE_URI')
    default = f"sqlite:///{join(ROOT_DIR, 'Database', 'database.db')}"

    # Unset, literal "None", or an unfilled <PLACEHOLDER> from .env.example.
    if not raw or raw == 'None' or ('<' in raw and '>' in raw):
        raw = default

    # Make relative sqlite paths independent of the working directory.
    if raw.startswith('sqlite:///./') or raw.startswith('sqlite:///../'):
        relative = raw[len('sqlite:///'):]
        raw = f"sqlite:///{normpath(join(ROOT_DIR, relative))}"

    # psycopg 3 is the installed driver; accept the bare scheme too.
    if raw.startswith("postgresql://") or raw.startswith("postgres://"):
        raw = "postgresql+psycopg://" + raw.split("://", 1)[1]

    if IS_PRODUCTION and raw.startswith("sqlite"):
        raise RuntimeError(
            "SQLite cannot serve concurrent writers or replicas; set DATABASE_URI to "
            "a PostgreSQL URL in staging/production"
        )
    return raw


DATABASE_URI: str = _resolve_database_uri()
# Per-process pool. Keep it small and scale out processes behind PgBouncer
# (transaction mode); 100 replicas x 10 connections is already 1,000.
DB_POOL_SIZE: int = _env_int("DB_POOL_SIZE", 10)
DB_MAX_OVERFLOW: int = _env_int("DB_MAX_OVERFLOW", 5)
DB_POOL_RECYCLE_SECONDS: int = _env_int("DB_POOL_RECYCLE_SECONDS", 1800)


def database_file_path() -> str | None:
    """Filesystem path of the SQLite database, or None for other backends."""
    if not DATABASE_URI.startswith('sqlite:///'):
        return None
    return DATABASE_URI[len('sqlite:///'):]


# ── redis (rate limits, job queue, canvas fan-out) ─────────────────────────
# Unset -> single-process fallbacks (in-memory limits, in-process jobs). Those
# are correct on one process only, so production requires Redis.
REDIS_URL: str = _env("REDIS_URL")
if IS_PRODUCTION and not REDIS_URL:
    raise RuntimeError("REDIS_URL is required in staging/production (rate limits, jobs, canvas sync)")
# Celery gets its own DB index so it never collides with Orion's Redis (P7).
CELERY_BROKER_URL: str = _env("CELERY_BROKER_URL", REDIS_URL)


# ── http ───────────────────────────────────────────────────────────────────
CORS_ORIGINS: list[str] = _env_list("CORS_ORIGINS", [
    "http://localhost:8080",
    "http://127.0.0.1:8080",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
])
TRUSTED_HOSTS: list[str] = _env_list("TRUSTED_HOSTS", ["127.0.0.1", "localhost", "testserver"])
# Number of reverse proxies in front of the API. Only then is X-Forwarded-For
# trusted for the client IP; otherwise a client could spoof it to dodge limits.
TRUSTED_PROXY_HOPS: int = _env_int("TRUSTED_PROXY_HOPS", 0)
PUBLIC_APP_URL: str = _env("PUBLIC_APP_URL", "http://localhost:8080")


# ── orion integration (Agent 6 / CRM) ──────────────────────────────────────
ORION_INGEST_URL: str = _env("ORION_INGEST_URL")          # e.g. https://app.example.com/orion/data/api/v1/ingest/events
ORION_INGEST_API_KEY: str = _env("ORION_INGEST_API_KEY")  # WRITE-scoped Orion API key
# Ed25519 private key (PEM) used to sign SSO hand-off tokens for Orion. Orion
# holds only the public key, so a compromised Orion cannot mint AakaarIO logins.
ORION_SSO_PRIVATE_KEY: str = _env("ORION_SSO_PRIVATE_KEY").replace("\\n", "\n")
ORION_WEB_URL: str = _env("ORION_WEB_URL", "http://localhost:8080/crm")
ORION_WEBHOOK_SECRET: str = _env("ORION_WEBHOOK_SECRET")


# ── rate limiting ──────────────────────────────────────────────────────────
def client_ip(request: Request) -> str:
    """Client address, honouring X-Forwarded-For only behind trusted proxies."""
    if TRUSTED_PROXY_HOPS > 0:
        forwarded = [p.strip() for p in request.headers.get("x-forwarded-for", "").split(",") if p.strip()]
        if len(forwarded) >= TRUSTED_PROXY_HOPS:
            return forwarded[-TRUSTED_PROXY_HOPS]
    return request.client.host if request.client else "unknown"


# Shared Redis storage makes "5/minute" hold across every replica; the
# in-memory default only limits per process.
limiter = Limiter(
    key_func=client_ip,
    storage_uri=REDIS_URL or "memory://",
    strategy="moving-window",
    # A Redis outage must not take login down with it.
    swallow_errors=True,
    in_memory_fallback_enabled=bool(REDIS_URL),
)


def user_or_ip(request: Request) -> str:
    """
    Rate-limit key for authenticated, expensive routes: the verified account id,
    so one user cannot spend everyone's LLM quota by rotating IPs, and users
    behind one NAT do not throttle each other. Falls back to the client IP.
    """
    header = request.headers.get("authorization", "")
    if header.lower().startswith("bearer "):
        from app.core.jwt_utilities import verify_token  # local: avoids an import cycle

        payload = verify_token(header[7:].strip())
        if payload and payload.get("uid"):
            return f"user:{payload['uid']}"
    return f"ip:{client_ip(request)}"


def rate_limit_handler(req: Request, exc: RateLimitExceeded):
    log.warning("rate limit exceeded: %s %s from %s", req.method, req.url.path, client_ip(req))
    return _rate_limit_exceeded_handler(req, exc)


__all__ = [
    "ACCESS_TOKEN_TTL_MINUTES", "CELERY_BROKER_URL", "CORS_ORIGINS", "DATABASE_URI",
    "ENVIRONMENT", "GEMINI_API_KEY", "IS_PRODUCTION", "JWT_HASH_ALGORITHM", "JWT_ISSUER",
    "ORION_INGEST_API_KEY", "ORION_INGEST_URL", "ORION_SSO_PRIVATE_KEY", "ORION_WEB_URL",
    "REDIS_URL", "ROOT_DIR", "SECRET_KEY", "TRUSTED_HOSTS", "client_ip",
    "database_file_path", "dirname", "limiter", "rate_limit_handler",
]
