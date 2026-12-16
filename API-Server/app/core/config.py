from fastapi import Request

from slowapi.errors import RateLimitExceeded
from slowapi import Limiter, _rate_limit_exceeded_handler


from dotenv import load_dotenv
from pathlib import Path
from os.path import join, normpath, dirname
from os import getenv



ROOT_DIR: Path = Path(__file__).parent.parent.parent
load_dotenv(join(ROOT_DIR, '.env'))

# Unset means production (security review F7/F14): a deployment that forgot to
# say what it is gets the strict checks. `python main.py` (the dev runner) and
# the tests set ENVIRONMENT=local/test; so does the local docker stack.
ENVIRONMENT: str = (getenv('ENVIRONMENT') or 'production').strip().lower()
IS_DEPLOYED: bool = ENVIRONMENT in ('production', 'staging')


def _csv(name: str, default: str) -> list[str]:
    return [p.strip() for p in (getenv(name) or default).split(',') if p.strip()]


# Browser origins allowed to call the API with credentials, and the Host
# headers it answers to. Deployments list their own; the defaults are the
# local dev servers only.
CORS_ORIGINS: list[str] = _csv('CORS_ORIGINS', 'http://localhost:8080,http://127.0.0.1:8080,http://localhost:3000,http://127.0.0.1:3000,http://127.0.0.1:5173')
TRUSTED_HOSTS: list[str] = _csv('TRUSTED_HOSTS', 'localhost,127.0.0.1')

# How many reverse proxies sit in front of the API. Each appends the address
# it received the request from to X-Forwarded-For, so the client is the entry
# that many places from the right. 0 (default) ignores the header entirely,
# since a client can send any X-Forwarded-For it likes.
TRUSTED_PROXY_HOPS: int = int(getenv('TRUSTED_PROXY_HOPS') or 0)


def client_ip(request: Request) -> str:
    direct = request.client.host if request.client else 'unknown'
    if TRUSTED_PROXY_HOPS <= 0:
        return direct
    chain = [p.strip() for p in (request.headers.get('x-forwarded-for') or '').split(',') if p.strip()]
    if len(chain) < TRUSTED_PROXY_HOPS:
        return direct
    return chain[-TRUSTED_PROXY_HOPS]


# Rate-limit counters. memory:// is per process — fine for one server, but with
# several API replicas each would count separately, so production sets
# RATE_LIMIT_STORAGE_URI=redis://… and every replica shares one count.
# Keyed on client_ip(), which honours TRUSTED_PROXY_HOPS.
limiter = Limiter(key_func=client_ip, storage_uri=(getenv('RATE_LIMIT_STORAGE_URI') or 'memory://').strip())

_EXAMPLE_SECRETS = {'', 'None', 'SERVER-SECRET-KEY', 'secret', 'change-me', 'test-secret'}


def _secret_key() -> str:
    """SECRET_KEY signs every login token and session. An unset value used to
    become the literal string "None" — a key anyone could guess. Deployed
    environments must set a real one; local runs without one get a random
    key per process (sign-ins then last until a restart)."""
    raw = (getenv('SECRET_KEY') or '').strip().strip('"').strip("'")
    if IS_DEPLOYED and (raw in _EXAMPLE_SECRETS or len(raw) < 32):
        raise RuntimeError(f'refusing to start in {ENVIRONMENT}: set SECRET_KEY to a random value of at least 32 characters')
    if raw and raw != 'None':
        return raw
    import secrets
    return secrets.token_urlsafe(48)


SECRET_KEY: str = _secret_key()

GEMINI_API_KEY: str = str(getenv('GEMINI_API_KEY'))

# Arix, the editor's frontend agent, runs on OpenRouter. The key stays on the
# server (never in the browser bundle — the UI is a static export, so any
# NEXT_PUBLIC_* value would ship to every visitor).
OPENROUTER_API_KEY: str = (getenv('OPENROUTER_API_KEY') or '').strip()
ARIX_MODEL: str = (getenv('ARIX_MODEL') or 'cohere/north-mini-code:free').strip()

# "Continue with Google" (OAuth 2.0 authorization-code flow). Create a Web
# OAuth client in Google Cloud Console and add GOOGLE_REDIRECT_URI to its
# "Authorized redirect URIs". FRONTEND_URL is where users land afterwards.
GOOGLE_CLIENT_ID: str = (getenv('GOOGLE_CLIENT_ID') or '').strip()
GOOGLE_CLIENT_SECRET: str = (getenv('GOOGLE_CLIENT_SECRET') or '').strip()
GOOGLE_REDIRECT_URI: str = (getenv('GOOGLE_REDIRECT_URI') or 'http://localhost:8000/api/v1/app/user/auth/google/callback').strip()
FRONTEND_URL: str = (getenv('FRONTEND_URL') or 'http://localhost:8080').strip().rstrip('/')

# ORION (the CRM) hand-off: AakaarIO signs a short-lived EdDSA token with the
# private key; ORION verifies it with the public key only. Generate a pair with
# `python -m app.core.sso`. ORION_WEB_URL is where the CRM web app is served
# (same domain under /crm in production — see the ORION deploy notes).
ORION_SSO_PRIVATE_KEY: str = (getenv('ORION_SSO_PRIVATE_KEY') or '').replace('\\n', '\n').strip()
ORION_WEB_URL: str = (getenv('ORION_WEB_URL') or 'http://localhost:8080/crm').strip().rstrip('/')
# Containers check the CRM over their private network; browser redirects still
# use ORION_WEB_URL. Outside Docker, the public URL remains the default check.
ORION_INTERNAL_WEB_URL: str = (getenv('ORION_INTERNAL_WEB_URL') or '').strip().rstrip('/')

# Facts AakaarIO -> ORION (sign-ups, plans, builds, deploys) go through the
# outbox (app/services/outbox.py) and the relay posts them here. Both empty:
# events wait in the outbox. `python -m scripts.bootstrap_aakaario` in Orion/
# prints both values.
ORION_INGEST_URL: str = (getenv('ORION_INGEST_URL') or '').strip()
ORION_INGEST_API_KEY: str = (getenv('ORION_INGEST_API_KEY') or '').strip()
# Shared with ORION: lets ORION's servers send their emails (sign-in codes,
# invitations, alerts) through AakaarIO's mail account. Empty = mail relay off.
ORION_MAIL_SECRET: str = (getenv('ORION_MAIL_SECRET') or '').strip()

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

def _resolve_database_uri() -> str:
    """
    Resolve DATABASE_URI, defaulting to a SQLite file under the project root.

    A relative sqlite path is resolved against ROOT_DIR rather than the current
    working directory, so `uvicorn app.cai:app` works from anywhere. An unset or
    placeholder value falls back to the default instead of crashing with
    "unable to open database file".
    """
    raw = (getenv('DATABASE_URI') or '').strip().strip('"').strip("'")
    default = f"sqlite:///{join(ROOT_DIR, 'Database', 'database.db')}"

    # Unset, literal "None", or an unfilled <PLACEHOLDER> from .env.example.
    if not raw or raw == 'None' or ('<' in raw and '>' in raw):
        return default

    # Make relative sqlite paths independent of the working directory.
    if raw.startswith('sqlite:///./') or raw.startswith('sqlite:///../'):
        relative = raw[len('sqlite:///'):]
        return f"sqlite:///{normpath(join(ROOT_DIR, relative))}"

    return raw


DATABASE_URI: str = _resolve_database_uri()


def database_file_path() -> str | None:
    """Filesystem path of the SQLite database, or None for other backends."""
    if not DATABASE_URI.startswith('sqlite:///'):
        return None
    return DATABASE_URI[len('sqlite:///'):]

JWT_HASH_ALGORITHM: str = "HS256"

def rate_limit_handler(req: Request, exc: RateLimitExceeded):
    ip = client_ip(req)
    print(f"Rate limit exceeded for: {req.method} {req.url} from IP: {ip}")
    # security_logger.warning(f"Rate limit exceeded for: {req.method} {req.url} from IP: {client_ip}")

    return _rate_limit_exceeded_handler(req, exc)
