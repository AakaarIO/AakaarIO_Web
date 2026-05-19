from fastapi import Request

from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from slowapi import Limiter, _rate_limit_exceeded_handler

from dotenv import load_dotenv
from pathlib import Path
from os.path import join
from os import getenv


limiter = Limiter(key_func=get_remote_address)

ROOT_DIR: Path = Path(__file__).parent.parent.parent
load_dotenv(join(ROOT_DIR, '.env'))

# Core
SECRET_KEY = getenv('SECRET_KEY')
if not SECRET_KEY or SECRET_KEY == 'None':
    raise ValueError("SECRET_KEY must be set in .env file")
SECRET_KEY = str(SECRET_KEY)

# Database URI — auto-convert relative SQLite paths to absolute
_raw_db_uri: str = str(getenv('DATABASE_URI', f'sqlite:///{ROOT_DIR / "app.db"}'))
if _raw_db_uri.startswith('sqlite:///./') or _raw_db_uri.startswith('sqlite://./'):
    # Relative path detected — convert to absolute
    _relative_path = _raw_db_uri.replace('sqlite:///./', '').replace('sqlite://./', '')
    DATABASE_URI: str = f'sqlite:///{ROOT_DIR / _relative_path}'
elif _raw_db_uri.startswith('sqlite:///') and not _raw_db_uri.startswith('sqlite:////'):
    # 3 slashes = relative, 4 slashes = absolute — ensure absolute
    _relative_path = _raw_db_uri.replace('sqlite:///', '')
    DATABASE_URI: str = f'sqlite:///{Path(_relative_path).resolve()}'
else:
    DATABASE_URI: str = _raw_db_uri

JWT_HASH_ALGORITHM: str = "HS256"
ENVIRONMENT: str = str(getenv('ENVIRONMENT', 'development'))

# LLM
GEMINI_API_KEY: str = str(getenv('GEMINI_API_KEY', ''))
ANTHROPIC_API_KEY: str = str(getenv('ANTHROPIC_API_KEY', ''))
LLM_PROVIDER: str = str(getenv('LLM_PROVIDER', 'gemini'))  # gemini | anthropic

# Redis
REDIS_URL: str = str(getenv('REDIS_URL', 'redis://localhost:6379/0'))


def rate_limit_handler(req: Request, exc: RateLimitExceeded):
    client_ip = req.client.host if req.client else 'unknown'
    print(f"Rate limit exceeded: {req.method} {req.url} from IP: {client_ip}")
    return _rate_limit_exceeded_handler(req, exc)

