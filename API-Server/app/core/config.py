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

SECRET_KEY: str = str(getenv('SECRET_KEY'))

GEMINI_API_KEY: str = str(getenv('GEMINI_API_KEY'))

DATABASE_URI: str = str(getenv('DATABASE_URI'))

JWT_HASH_ALGORITHM: str = "HS256"

def rate_limit_handler(req: Request, exc: RateLimitExceeded):
    client_ip = req.client.host if req.client else 'unknown'
    print(f"Rate limit exceeded for: {req.method} {req.url} from IP: {client_ip}")
    # security_logger.warning(f"Rate limit exceeded for: {req.method} {req.url} from IP: {client_ip}")

    return _rate_limit_exceeded_handler(req, exc)
