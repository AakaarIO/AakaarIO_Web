from fastapi import Request

from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from slowapi import Limiter, _rate_limit_exceeded_handler


from dotenv import load_dotenv
from pathlib import Path
from os.path import join, normpath, dirname
from os import getenv



limiter = Limiter(key_func=get_remote_address)

ROOT_DIR: Path = Path(__file__).parent.parent.parent
load_dotenv(join(ROOT_DIR, '.env'))

SECRET_KEY: str = str(getenv('SECRET_KEY'))

GEMINI_API_KEY: str = str(getenv('GEMINI_API_KEY'))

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
    client_ip = req.client.host if req.client else 'unknown'
    print(f"Rate limit exceeded for: {req.method} {req.url} from IP: {client_ip}")
    # security_logger.warning(f"Rate limit exceeded for: {req.method} {req.url} from IP: {client_ip}")

    return _rate_limit_exceeded_handler(req, exc)
