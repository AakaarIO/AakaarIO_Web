"""LLM-spending routes: auth (S2/P1), credits (P8), async jobs, owner scoping."""
import time
import uuid

import pytest
from sqlmodel import Session, select

from app.models import engine
from app.models.user import CreditLedger, User

GEN_ROUTES = [
    ("/api/v1/app/design/generate", {"prompt": "hi"}),
    ("/api/v1/app/design/generate-ui", {"prompt": "a landing page"}),
    ("/api/v1/app/design/generate-ui/jsx", {"description": "x", "niche": "SaaS Dashboard"}),
    ("/api/v1/app/backend/generate", {"description": "x", "niche": "REST CRUD API"}),
    ("/api/v1/app/generate-full", {"description": "x"}),
    ("/api/v1/app/blueprint/generate", {"description": "a crm"}),
    ("/api/v1/app/blueprint/followups", {"description": "a crm"}),
    ("/api/v1/app/agents/blueprint", {"requirement": "a crm"}),
    ("/api/v1/app/agents/pipeline", {"requirement": "a crm"}),
    ("/api/v1/app/deploy", {"project_id": "p1", "app_name": "x", "files": [{"path": "a", "content": ""}]}),
]


@pytest.mark.parametrize("path,body", GEN_ROUTES)
def test_generation_routes_require_login(client, path, body):
    assert client.post(path, json=body).status_code == 401


def _credits(email: str) -> int:
    with Session(engine) as s:
        return s.get(User, email).credits


def test_generation_charges_credits_and_ledgers(client, make_user):
    u = make_user()
    before = _credits(u["email"])
    r = client.post("/api/v1/app/blueprint/followups", headers=u["headers"], json={"description": "a crm"})
    assert r.status_code in (200, 503)
    after = _credits(u["email"])
    if r.status_code == 200:
        assert after == before - 1
        with Session(engine) as s:
            rows = s.exec(select(CreditLedger).where(CreditLedger.user_uid == u["uid"])).all()
        assert rows and rows[-1].delta == -1
    else:
        assert after == before, "failed generation must be refunded"


def test_insufficient_credits_is_402_and_atomic(client, make_user):
    u = make_user()
    with Session(engine) as s:
        row = s.get(User, u["email"])
        row.credits = 3
        s.add(row)
        s.commit()
    r = client.post("/api/v1/app/agents/pipeline", headers=u["headers"], json={"requirement": "a crm"})
    assert r.status_code == 402
    assert _credits(u["email"]) == 3


def test_pipeline_is_async_and_owner_scoped(client, make_user):
    owner, other = make_user(), make_user()
    r = client.post("/api/v1/app/agents/pipeline", headers=owner["headers"], json={"requirement": "a crm"})
    assert r.status_code == 202, r.text
    job = r.json()
    assert job["status"] in ("QUEUED", "RUNNING", "SUCCEEDED", "FAILED")
    url = f"/api/v1/app/agents/jobs/{job['job_id']}"
    assert client.get(url, headers=other["headers"]).status_code == 404
    deadline = time.time() + 20
    status = None
    while time.time() < deadline:
        status = client.get(url, headers=owner["headers"]).json()["status"]
        if status in ("SUCCEEDED", "FAILED"):
            break
        time.sleep(0.2)
    assert status in ("SUCCEEDED", "FAILED")


def test_task_detail_is_owner_only(client, make_user):
    owner, other = make_user(), make_user()
    from app.agents.boss.task_decomposer import decompose

    msgs = decompose(str(uuid.uuid4()), owner["uid"], "a crm")
    tid = msgs[0].task_id
    assert client.get(f"/api/v1/app/agents/tasks/{tid}", headers=other["headers"]).status_code == 404
    assert client.get(f"/api/v1/app/agents/tasks/{tid}", headers=owner["headers"]).status_code == 200


def test_agent_status_lists_all_agents(client):
    agents = client.get("/api/v1/app/agents/status").json()["agents"]
    for key in ("1_blueprint", "2_backend", "3_frontend", "4_connect", "5_deploy", "6_maintenance"):
        assert key in agents


def test_errors_do_not_leak_internals(client, user, monkeypatch):
    import app.api.backend as backend

    async def boom(*a, **k):
        raise RuntimeError("secret internal detail: api_key=sk-123")

    monkeypatch.setattr(backend, "call_gemini", boom)
    r = client.post("/api/v1/app/backend/generate", headers=user["headers"],
                    json={"description": "x", "niche": "REST CRUD API"})
    assert r.status_code == 503
    assert "sk-123" not in r.text and "secret internal" not in r.text
