"""Security review F6, F7 and F10.

F6  every endpoint that spends model tokens needs a signed-in user with credits,
    under a per-user rate limit.
F7  CORS / trusted hosts / proxy hops come from the environment, and a deployed
    server refuses to start with a missing or example SECRET_KEY.
F10 a generation task is readable by its owner only.
"""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from limits import parse_many
from sqlmodel import Session, SQLModel, create_engine

import app.api.agents as agents_api
import app.api.design  # noqa: F401 - attaches routes to designAPI
import app.api.generate_full  # noqa: F401 - attaches routes to generateFullAPI
import app.core.ai_guard as guard
import app.core.config as config
from app.api import agentsAPI, designAPI, generateFullAPI
from app.api.backend import backendAPI
from app.api.blueprint import blueprintAPI
from app.billing import service
from app.core.config import limiter
from app.core.jwt_utilities import generate_token
from app.models.pipeline import GenerationTask

ROOT = Path(__file__).resolve().parent.parent

AI_ROUTES = [
    "/api/v1/app/design/generate",
    "/api/v1/app/design/arix",
    "/api/v1/app/design/generate-ui",
    "/api/v1/app/design/generate-ui/jsx",
    "/api/v1/app/design/generate-ui/stream",
    "/api/v1/app/generate-full",
    "/api/v1/app/backend/generate",
    "/api/v1/app/blueprint/generate",
    "/api/v1/app/blueprint/followups",
    "/api/v1/app/agents/blueprint",
    "/api/v1/app/agents/pipeline",
]


@pytest.fixture
def c(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'a.db'}", connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    monkeypatch.setattr(service, "engine", engine)
    monkeypatch.setattr(agents_api, "engine", engine)
    limiter.reset()
    app = FastAPI()
    for r in (designAPI, generateFullAPI, backendAPI, blueprintAPI, agentsAPI):
        app.include_router(r)
    client = TestClient(app, raise_server_exceptions=False)
    client.engine = engine

    def login():
        uid = str(uuid4())
        return uid, {"Authorization": "Bearer " + generate_token({"uid": uid, "email": f"{uid[:8]}@example.com"})}

    client.login = login
    yield client
    engine.dispose()


@pytest.mark.parametrize("path", AI_ROUTES)
def test_ai_routes_refuse_anonymous_and_forged_callers(c, path):
    assert c.post(path, json={}).status_code == 401
    assert c.post(path, json={}, headers={"Authorization": "Bearer forged"}).status_code == 401


def test_ai_routes_refuse_an_account_with_no_credits(c):
    uid, hdrs = c.login()
    service.account(uid)                                       # new account: Start plan + trial grant
    service.record_usage(uid, "spent", service.balance(uid))   # spend all of it
    r = c.post("/api/v1/app/design/generate-ui/jsx", json={"description": "x", "niche": "nope"}, headers=hdrs)
    assert r.status_code == 402


def test_ai_routes_are_rate_limited_per_user(c, monkeypatch):
    monkeypatch.setattr(guard, "AI_RATE_LIMITS", parse_many("2/minute"))
    uid, hdrs = c.login()
    body = {"description": "x", "niche": "not-a-niche"}       # 400 after the guard, no model call
    codes = [c.post("/api/v1/app/design/generate-ui/jsx", json=body, headers=hdrs).status_code for _ in range(3)]
    assert codes == [400, 400, 429]
    _, other = c.login()                                       # another user has their own budget
    assert c.post("/api/v1/app/design/generate-ui/jsx", json=body, headers=other).status_code == 400


def test_task_detail_is_owner_only(c, monkeypatch):
    owner, owner_hdrs = c.login()
    _, other_hdrs = c.login()
    task = GenerationTask(project_id="p1", user_id=owner, agent_id=1, task_type="blueprint")
    with Session(c.engine) as s:
        s.add(task)
        s.commit()
        tid = str(task.task_id)
    monkeypatch.setattr(agents_api.audit, "for_task", lambda task_id: [])
    path = f"/api/v1/app/agents/tasks/{tid}"
    assert c.get(path).status_code == 401
    assert c.get(path, headers=other_hdrs).status_code == 404
    assert c.get(path, headers=owner_hdrs).status_code == 200


# ── F7 ────────────────────────────────────────────────────────────────────
class _Req:
    def __init__(self, xff, peer="10.0.0.2"):
        self.headers = {"x-forwarded-for": xff} if xff else {}
        self.client = type("C", (), {"host": peer})()


def test_client_ip_ignores_forwarded_for_unless_proxies_are_declared(monkeypatch):
    monkeypatch.setattr(config, "TRUSTED_PROXY_HOPS", 0)
    assert config.client_ip(_Req("6.6.6.6")) == "10.0.0.2"          # spoofed header ignored
    monkeypatch.setattr(config, "TRUSTED_PROXY_HOPS", 1)
    assert config.client_ip(_Req("6.6.6.6, 203.0.113.9")) == "203.0.113.9"   # the proxy's own entry
    assert config.client_ip(_Req(None)) == "10.0.0.2"


def _boot(env: dict) -> subprocess.CompletedProcess:
    base = {k: v for k, v in os.environ.items() if k not in ("ENVIRONMENT", "SECRET_KEY")}
    return subprocess.run([sys.executable, "-c", "import app.core.config as c; print(c.CORS_ORIGINS, c.TRUSTED_HOSTS)"],
                          cwd=ROOT, env={**base, "PYTHONIOENCODING": "utf-8", **env}, capture_output=True, text=True, timeout=120)


@pytest.mark.parametrize("secret", ["", "SERVER-SECRET-KEY", "None", "short-key"])
def test_deployed_server_refuses_a_weak_secret_key(secret):
    # An empty value in the process env still beats the .env file (load_dotenv doesn't override).
    r = _boot({"ENVIRONMENT": "production", "SECRET_KEY": secret})
    assert r.returncode != 0 and "SECRET_KEY" in r.stderr


@pytest.mark.skipif("ENVIRONMENT=" in (ROOT / ".env").read_text(errors="ignore") if (ROOT / ".env").exists() else False,
                    reason="this checkout's .env sets ENVIRONMENT, so 'unset' can't be observed here")
def test_unset_environment_means_production():
    r = _boot({"SECRET_KEY": "SERVER-SECRET-KEY"})
    assert r.returncode != 0 and "refusing to start in production" in r.stderr


def test_cors_and_trusted_hosts_come_from_the_environment():
    r = _boot({"ENVIRONMENT": "production", "SECRET_KEY": "k" * 40,
               "CORS_ORIGINS": "https://app.example.com", "TRUSTED_HOSTS": "app.example.com,api.example.com"})
    assert r.returncode == 0, r.stderr
    assert r.stdout.strip() == "['https://app.example.com'] ['app.example.com', 'api.example.com']"
