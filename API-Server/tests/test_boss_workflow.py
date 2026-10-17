"""Boss Agent workflow: plan → specialists → quality gate → targeted retries → release → monitor.

Offline: the language models are scripted (tests/_fake_llm.py for the Blueprint
agent, a scripted Gemini for Backend / Frontend). Everything else is real — the
Boss's gate, Site Host deployments (preview + production), health probes,
rollback, Maintenance IO registration and the audit trail.
"""
from __future__ import annotations

import re

import pytest
from sqlmodel import SQLModel, Session, create_engine, select

import app.maintenance.models  # noqa: F401
import app.models.pipeline  # noqa: F401
import app.sitehost.models  # noqa: F401
from app.agents.boss import gate as boss_gate
from app.agents.boss import workflow
from app.agents.boss.api import install as install_boss
from app.core.frontend_gen import gemini_client
from app.maintenance import integration, netguard
from app.models.pipeline import BossArtifact, BossRun, EscalationTicket
from app.services.audit_service import AuditService
from app.sitehost import engine as site_engine
from app.sitehost.runtime import ctx
from tests._fake_llm import install as install_fake_llm
from tests.test_maintenance import World

B = "/api/v1/app/boss"
REQ = "A CRM to track customers and deals for a small sales team"


class ScriptedGemini:
    """Backend: implements the contract it's given (optionally dropping endpoints until
    corrected). Frontend: a component that lists the entities (optionally calling an
    endpoint outside the contract until corrected)."""

    def __init__(self, backend_omit=None, backend_always_omit=False, frontend_bad_call=False):
        self.backend_omit = backend_omit
        self.backend_always_omit = backend_always_omit
        self.frontend_bad_call = frontend_bad_call
        self.prompts = {"backend_gen": [], "frontend_gen": []}

    async def __call__(self, prompt, *, agent="frontend_gen"):
        self.prompts[agent].append(prompt)
        corrected = "CORRECTIONS REQUIRED" in prompt
        contract = re.search(r"API contract \(implement / call EXACTLY these\): (.*)", prompt).group(1).split(", ")
        tables = [t.split("(")[0] for t in re.search(r"Tables: (.*)", prompt).group(1).split("; ")]
        if agent == "backend_gen":
            eps = [e for e in contract if not (self.backend_omit and e == self.backend_omit and (self.backend_always_omit or not corrected))]
            routes = "\n".join(f"app.{m.lower()}('{re.sub(r'{(\w+)}', r':\1', p)}', (req, res) => res.json({{ ok: true }}));" for m, p in (e.split(" ", 1) for e in eps))
            models = "\n\n".join(f"model {t.title().replace('_', '')} {{\n  id Int @id @default(autoincrement())\n}}" for t in tables)
            return (f"// FILE: src/index.ts\n```ts\nimport express from 'express';\nconst app = express();\n{routes}\napp.listen(3000);\n```\n---FILE_SEPARATOR---\n"
                    f"// FILE: prisma/schema.prisma\n```prisma\ndatasource db {{\n  provider = \"postgresql\"\n  url = env(\"DATABASE_URL\")\n}}\n\n{models}\n```")
        call = "/api/v1/unknown" if self.frontend_bad_call and not corrected else "/api/v1/customers"
        items = "".join(f"<li className=\"p-2\">{t.title()}</li>" for t in tables)
        return (f"```jsx\nfunction GeneratedComponent() {{\n  const [rows, setRows] = useState([]);\n"
                f"  useEffect(() => {{ fetch('{call}').then((r) => r.json()).then(setRows).catch(() => {{}}); }}, []);\n"
                f"  return (<main className=\"p-6\"><h1 className=\"text-2xl\">CRM</h1><ul>{items}</ul><p>{{rows.length}} rows</p></main>);\n}}\n```")


@pytest.fixture
def b(tmp_path, monkeypatch):
    saved = dict(vars(ctx))
    engine = create_engine(f"sqlite:///{tmp_path / 'b.db'}", connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    ctx._engine = engine
    ctx.data_dir = tmp_path / "data"
    ctx.sites_domain, ctx.sites_scheme, ctx.sites_port = "localhost", "http", "8000"
    ctx.allow_local_builds, ctx.sandbox = False, None
    old_worker = site_engine.worker
    site_engine.worker = site_engine.Worker(inline=True)
    site_engine.resolver.invalidate()
    site_engine.resolver._manifests.clear()
    for k, v in {"MAINT_RETRY_DELAY_S": "0", "MAINT_VERIFY_DELAY_S": "0", "MAINT_INLINE_REPAIRS": "1", "SITEHOST_SECRETS_KEY": "boss-test-key-0123456789",
                 "MAINT_AUTO_ANALYZE": "0", "BOSS_INLINE": "1", "BOSS_MAX_RETRIES": "3", "BOSS_DEPLOY_TIMEOUT_S": "20", "BOSS_AUTO_PROMOTE": ""}.items():
        monkeypatch.setenv(k, v)
    monkeypatch.setattr(workflow, "engine", engine)  # never the real database
    monkeypatch.setattr(workflow, "audit", AuditService(engine))
    from app.core.config import limiter

    limiter.reset()
    world = World(tmp_path)
    install_boss(world.app, resume=False)
    install_fake_llm()
    world.engine = engine
    yield world
    integration.ACTIVE = False
    site_engine.worker.stop()
    site_engine.worker = old_worker
    vars(ctx).clear()
    vars(ctx).update(saved)
    engine.dispose()


def run(b, requirement=REQ, who="alice", name="Sales CRM"):
    r = b.c.post(f"{B}/runs", json={"requirement": requirement, "project_name": name}, headers=b.auth(who))
    assert r.status_code == 200, r.text
    return r.json()


def post(b, path, body=None, who="alice"):
    return b.c.post(B + path, json=body or {}, headers=b.auth(who))


class TestBossWorkflow:
    def test_plan_gate_candidate_approval_production_and_monitoring(self, b, monkeypatch):
        g = ScriptedGemini()
        monkeypatch.setattr(gemini_client, "call_gemini", g)
        r = run(b)
        assert r["status"] == "AWAITING_RELEASE", r["transitions"]
        assert [t["to"] for t in r["transitions"]] == ["RECEIVED", "PLANNING", "EXECUTING", "VALIDATING", "APPROVED", "DEPLOYING", "AWAITING_RELEASE"]
        assert [n["id"] for n in r["plan"]["graph"]] == ["blueprint", "backend", "frontend", "release"] and r["plan"]["acceptance_criteria"]
        gate = {c["key"]: c for c in r["gate"]["checks"]}
        assert r["gate"]["passed"] and all(gate[k]["status"] == "passed" for k in ("backend_structure", "backend_schema", "backend_contract", "frontend_component", "frontend_contract", "security", "bundle_preflight"))
        assert gate["typescript_compile"]["status"] == "not_run"  # never claimed
        res = r["tasks"]["backend"]["result"]
        assert set(res) >= {"taskId", "agent", "status", "summary", "changedFiles", "tests", "dependencies", "knownIssues", "needsBossReview"} and "src/index.ts" in res["changedFiles"]
        cand = r["release"]["candidate"]
        assert cand["health"]["healthy"] and netguard.fetch(cand["url"] + "/app.jsx").status == 200
        assert not any(t["kind"] == "production" for t in r["approvals"])
        phases = [m["phase"] for m in r["messages"]]
        assert phases[:3] == ["received", "planning", "plan"] and "validated" in phases and "ready" in phases
        assert post(b, f"/runs/{r['id']}/approve-release", who="bob").status_code == 404  # someone else's run
        done = post(b, f"/runs/{r['id']}/approve-release").json()
        assert done["status"] == "COMPLETED" and done["release"]["production"]["health"]["healthy"]
        assert netguard.fetch(done["release"]["production"]["url"]).status == 200
        assert done["monitoring"]["available"] and done["monitoring"]["first_check"]["ok"]
        assert any("Deployed and healthy" in m["text"] for m in done["messages"]) and done["report"]["limitations"]
        assert post(b, f"/runs/{r['id']}/approve-release").status_code == 409

    def test_failure_goes_to_the_responsible_agent(self, b, monkeypatch):
        g = ScriptedGemini(backend_omit="GET /api/v1/customers")  # the UI calls it; the backend forgot it
        monkeypatch.setattr(gemini_client, "call_gemini", g)
        r = run(b)
        assert r["status"] == "AWAITING_RELEASE"
        assert len(r["tasks"]["backend"]["attempts"]) == 2 and len(r["tasks"]["frontend"]["attempts"]) == 1  # only the backend was asked again
        assert "CORRECTIONS REQUIRED" in g.prompts["backend_gen"][-1] and "GET /api/v1/customers" in g.prompts["backend_gen"][-1]
        assert len(g.prompts["frontend_gen"]) == 1
        retry = next(t for t in r["transitions"] if t["to"] == "RETRYING")
        assert "API contract" in retry["why"]
        assert any(m["phase"] == "repairing" and "backend agent" in m["text"] for m in r["messages"])

    def test_frontend_outside_contract_is_the_frontends_fix(self, b, monkeypatch):
        monkeypatch.setattr(gemini_client, "call_gemini", ScriptedGemini(frontend_bad_call=True))
        r = run(b)
        assert r["status"] == "AWAITING_RELEASE"
        assert len(r["tasks"]["frontend"]["attempts"]) == 2 and len(r["tasks"]["backend"]["attempts"]) == 1

    def test_retry_budget_blocks_escalates_and_user_can_grant_more(self, b, monkeypatch):
        monkeypatch.setenv("BOSS_MAX_RETRIES", "2")
        monkeypatch.setattr(gemini_client, "call_gemini", ScriptedGemini(backend_omit="GET /api/v1/customers", backend_always_omit=True))
        r = run(b)
        assert r["status"] == "BLOCKED" and r["error"] == "RETRIES_EXHAUSTED" and len(r["tasks"]["backend"]["attempts"]) == 2
        assert not r["release"]  # nothing released
        with Session(b.engine) as s:
            assert s.exec(select(EscalationTicket).where(EscalationTicket.task_id == r["id"])).first().agent_id == 2
            assert len(s.exec(select(BossArtifact).where(BossArtifact.run_id == r["id"], BossArtifact.agent == "backend")).all()) == 2
        again = post(b, f"/runs/{r['id']}/retry").json()
        assert again["status"] == "BLOCKED" and len(again["tasks"]["backend"]["attempts"]) == 3 and again["retry_limit"] == 3

    def test_vague_request_asks_first(self, b, monkeypatch):
        monkeypatch.setattr(gemini_client, "call_gemini", ScriptedGemini())
        r = run(b, requirement="an app")
        assert r["status"] == "BLOCKED" and r["error"] == "NEEDS_CLARIFICATION" and r["messages"][-1]["phase"] == "clarify"
        assert post(b, f"/runs/{r['id']}/retry", {"requirement": "ok"}).status_code == 400
        r = post(b, f"/runs/{r['id']}/retry", {"requirement": REQ}).json()
        assert r["status"] == "AWAITING_RELEASE" and r["requirement"] == REQ

    def test_unhealthy_production_rolls_back(self, b, monkeypatch):
        monkeypatch.setattr(gemini_client, "call_gemini", ScriptedGemini())
        first = post(b, f"/runs/{run(b)['id']}/approve-release").json()
        assert first["status"] == "COMPLETED"
        second = run(b)
        workflow._update(second["id"], project_id=first["project_id"])  # a new release of the same app
        real = workflow._health
        monkeypatch.setattr(workflow, "_health", lambda base: {"healthy": False, "checks": [{"path": "/", "status": 500, "ms": 3, "ok": False, "detail": "server error"}]} if "-preview" not in base and base.count(".") <= 1 else real(base))
        out = post(b, f"/runs/{second['id']}/approve-release").json()
        assert out["status"] == "FAILED" and out["error"] == "PRODUCTION_UNHEALTHY"
        assert [t["to"] for t in out["transitions"]][-2:] == ["ROLLING_BACK", "FAILED"]
        assert out["release"]["rollback"]["outcome"].startswith("rolled back to release " + first["release"]["production"]["deployment_id"][:8])

    def test_keep_preview_and_cancel(self, b, monkeypatch):
        monkeypatch.setattr(gemini_client, "call_gemini", ScriptedGemini())
        r = run(b)
        kept = post(b, f"/runs/{r['id']}/keep-preview").json()
        assert kept["status"] == "COMPLETED" and kept["report"]["outcome"] == "PREVIEW_ONLY" and not kept["release"].get("production")
        blocked = run(b, requirement="an app")
        assert post(b, f"/runs/{blocked['id']}/cancel").json()["status"] == "FAILED"
        assert b.c.get(f"{B}/runs", headers=b.auth()).json()["runs"][0]["id"] == blocked["id"]
        assert b.c.get(f"{B}/runs/{r['id']}", headers=b.auth("bob")).status_code == 404


class TestBossGate:
    BP = {"app_name": "Shop", "api_endpoints": [{"method": "GET", "path": "/api/v1/products"}, {"method": "POST", "path": "/api/v1/orders"}],
          "db_tables": [{"name": "product", "entity": "Product"}, {"name": "order", "entity": "Order"}]}
    OK = {"backend": {"status": "completed"}, "frontend": {"status": "completed"}}
    BE = {"src/index.ts": "const r = express.Router();\nr.get('/products', h);\nr.post('/orders', h);\napp.use('/api/v1', r);",
          "prisma/schema.prisma": "model Product {\n id Int @id\n}\nmodel Order {\n id Int @id\n}"}

    def fe(self, call):
        return {"frontend/GeneratedComponent.jsx": "function GeneratedComponent() {\n  useEffect(() => { fetch('" + call + "'); }, []);\n  return <div>Product Order list " + "x" * 200 + "</div>;\n}"}

    def test_responsibility_routing(self, b):
        v = boss_gate.run_gate(self.BP, self.OK, {"backend": self.BE, "frontend": self.fe("/api/v1/products")})
        assert v["passed"], [c for c in v["checks"] if c["status"] != "passed"]
        v = boss_gate.run_gate(self.BP, self.OK, {"backend": self.BE, "frontend": self.fe("/api/v1/carts")})
        assert v["responsible"] == ["frontend"]
        be = dict(self.BE, **{"src/index.ts": "const r = express.Router();\nr.post('/orders', h);\napp.use('/api/v1', r);"})
        v = boss_gate.run_gate(self.BP, self.OK, {"backend": be, "frontend": self.fe("/api/v1/products")})
        fc = next(c for c in v["checks"] if c["key"] == "frontend_contract")
        assert v["responsible"] == ["backend"] and fc["responsible"] == "backend" and "doesn't implement" in fc["detail"]
        leaky = dict(self.BE, **{"src/config.ts": "export const key = 'sk_live_" + "a" * 32 + "';"})
        v = boss_gate.run_gate(self.BP, self.OK, {"backend": leaky, "frontend": self.fe("/api/v1/products")})
        assert next(c for c in v["checks"] if c["key"] == "security")["status"] == "failed"

    def test_invalid_transition_is_refused(self, b, monkeypatch):
        monkeypatch.setattr(gemini_client, "call_gemini", ScriptedGemini())
        r = run(b)
        with pytest.raises(workflow.BossError):
            workflow.transition(r["id"], "MONITORING")  # AWAITING_RELEASE can only go to DEPLOYING / COMPLETED / BLOCKED
        with Session(b.engine) as s:
            assert s.get(BossRun, r["id"]).status == "AWAITING_RELEASE"
