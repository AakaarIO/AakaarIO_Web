"""
Fixtures for the pytest suites (the older tests/test_*.py files are standalone
scripts; run those with `python tests/<file>.py`).

Every session gets a throwaway SQLite database migrated with Alembic exactly
as the app migrates itself, and the LLM is stubbed, so no network or API key
is ever needed.
"""
import os
import sys
import tempfile
import uuid

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)

_tmp = tempfile.mkdtemp(prefix="aakaario-pytest-")
os.environ["SECRET_KEY"] = "pytest-secret-key-that-is-long-enough-123456"
os.environ["GEMINI_API_KEY"] = "dummy"
os.environ["DATABASE_URI"] = f"sqlite:///{os.path.join(_tmp, 'test.db')}"
os.environ.pop("REDIS_URL", None)
os.environ.pop("CELERY_BROKER_URL", None)
os.environ.pop("ARTIFACTS_BUCKET", None)
for key in list(os.environ):
    if key.startswith("DEPLOY_"):
        os.environ.pop(key)

import pytest  # noqa: E402

from tests._fake_llm import install  # noqa: E402

FAKE_LLM = install()

from fastapi.testclient import TestClient  # noqa: E402

from app.cai import app  # noqa: E402
from app.core.config import limiter  # noqa: E402


@pytest.fixture(autouse=True)
def _reset_rate_limits():
    limiter.reset()
    yield


@pytest.fixture(scope="session")
def client() -> TestClient:
    return TestClient(app, base_url="http://localhost", raise_server_exceptions=False)


def _signup(client: TestClient, email: str | None = None, password: str = "correcthorse1") -> dict:
    email = email or f"u-{uuid.uuid4().hex[:10]}@example.com"
    r = client.post("/api/v1/app/user/auth/signup",
                    data={"fullname": "Test User", "email": email, "password": password})
    assert r.status_code == 200, r.text
    body = r.json()
    body["password"] = password
    body["headers"] = {"Authorization": f"Bearer {body['token']}"}
    return body


@pytest.fixture
def user(client):
    return _signup(client)


@pytest.fixture
def make_user(client):
    return lambda **kw: _signup(client, **kw)
