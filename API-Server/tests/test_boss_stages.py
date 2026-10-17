# tests/test_boss_stages.py
#
# Bolt's continuous supervision: a persistent gate per lifecycle stage, structured
# reviews, the dependency rules, invalidation, Maintenance IO / SEO / final
# verification stages, the canonical project state and the delivery report.
# Same offline world as test_boss_workflow (scripted models, real Deployer,
# Maintenance IO and SEO).
from __future__ import annotations

import pytest
from pydantic import ValidationError
from sqlmodel import Session, select

from app.agents.boss import gate as boss_gate
from app.agents.boss import stages
from app.core.frontend_gen import gemini_client
from app.maintenance.models import MaintSeoAudit, MaintSeoSchedule
from app.models.pipeline import BossReview
from tests.test_boss_workflow import REQ, ScriptedGemini, b, post, run  # noqa: F401 — the Boss test world

B = "/api/v1/app/boss"
STATE_KEYS = {"workspace_id", "project_id", "task_id", "original_prompt", "requirements", "acceptance_criteria", "blueprint_version", "implementation_status",
              "test_results", "quality_gate_status", "deployment_status", "deployment_version", "maintenance_registration_status", "seo_configuration_status",
              "seo_last_audit_status", "approval_records", "blockers", "audit_events"}


def start(b, options=None, **kw):
    r = b.c.post(f"{B}/runs", json={"requirement": kw.get("requirement", REQ), "project_name": "Sales CRM", **({"options": options} if options else {})}, headers=b.auth())
    assert r.status_code == 200, r.text
    return r.json()


def gates(r):
    return {g["id"]: g for g in r["stages"]}


def reviews(b, run_id, stage=None):
    return b.c.get(f"{B}/runs/{run_id}/reviews", params={"stage": stage} if stage else {}, headers=b.auth()).json()["reviews"]


class TestGateRules:
    def test_no_self_approval_no_unproven_approval_no_skipping(self, b, monkeypatch):
        monkeypatch.setattr(gemini_client, "call_gemini", ScriptedGemini())
        r = run(b, requirement="an app")  # blocked at intake: blueprint never approved
        assert gates(r)["intake"]["status"] == "BLOCKED" and gates(r)["blueprint"]["status"] == "PENDING"
        with pytest.raises(stages.GateError) as e:
            stages.start(r["id"], "backend")  # backend can't start before the blueprint gate
        assert e.value.code == "GATE_CLOSED"
        sub = stages.StageSubmission(project_id=r["project_id"], run_id=r["id"], stage="intake", submitted_by="bolt", summary="I approve myself")
        with pytest.raises(stages.GateError) as e:
            stages.review(sub, lambda s, g: stages.BoltDecision(decision="APPROVED", stage="intake", passed_criteria=["x"], evidence=["x"]))
        assert e.value.code == "SELF_APPROVAL"
        with pytest.raises(ValidationError):
            stages.BoltDecision(decision="APPROVED", stage="intake", passed_criteria=["a"], failed_criteria=["b"])
        with pytest.raises(ValidationError):
            stages.BoltDecision(decision="APPROVED", stage="intake")  # no evidence
        with pytest.raises(ValidationError):
            stages.BoltDecision(decision="CHANGES_REQUESTED", stage="intake", failed_criteria=["b"])  # which changes?

    def test_scope_check_keeps_agents_in_their_lane(self):
        bp = {"app_name": "Shop", "api_endpoints": [], "db_tables": []}
        ok = {"backend": {"status": "completed"}, "frontend": {"status": "completed"}}
        v = boss_gate.run_gate(bp, ok, {"backend": {"src/index.ts": "x", "frontend/GeneratedComponent.jsx": "y"}, "frontend": {"frontend/GeneratedComponent.jsx": "z", "src/hack.ts": "q"}})
        c = {x["key"]: x for x in v["checks"]}
        assert c["backend_scope"]["status"] == "failed" and c["backend_scope"]["responsible"] == "backend"
        assert c["frontend_scope"]["status"] == "failed" and c["frontend_scope"]["responsible"] == "frontend"


class TestLifecycle:
    def test_every_stage_reviewed_maintenance_seo_and_delivery(self, b, monkeypatch):
        monkeypatch.setattr(gemini_client, "call_gemini", ScriptedGemini())
        opts = {"maintenance": True, "seo": {"initial_audit": True, "schedule": {"frequency": "weekly", "weekday": 2, "time_of_day": "04:30", "timezone": "Asia/Kolkata"}}}
        r = start(b, opts)
        g = gates(r)
        assert r["status"] == "AWAITING_RELEASE"
        assert all(g[s]["status"] == "APPROVED" for s in ("intake", "blueprint", "backend", "frontend", "integration", "testing")), {k: v["status"] for k, v in g.items()}
        assert g["deployment"]["status"] == "SUBMITTED_FOR_REVIEW" and "approval" in g["deployment"]["detail"]
        assert all(g[s]["status"] == "PENDING" for s in ("maintenance", "seo", "delivery"))
        done = post(b, f"/runs/{r['id']}/approve-release").json()
        g = gates(done)
        assert done["status"] == "COMPLETED" and all(x["status"] == "APPROVED" for x in g.values()), {k: (v["status"], v["detail"]) for k, v in g.items()}
        assert [t["to"] for t in done["transitions"]][-4:] == ["MONITORING", "SEO_SETUP", "VERIFYING", "COMPLETED"]
        # every review is Bolt's, on someone else's submission, with evidence
        rv = reviews(b, r["id"])
        assert {x["stage"] for x in rv} == set(stages.STAGE_IDS)
        assert all(x["reviewer"] == "bolt" and x["submitted_by"] != "bolt" for x in rv)
        assert all(x["evidence"] or x["passed_criteria"] for x in rv if x["decision"] == "APPROVED")
        # the order Bolt approved them in respects the dependencies
        first_ok = {}
        for x in rv:
            if x["decision"] == "APPROVED":
                first_ok.setdefault(x["stage"], x["id"])
        for sid, deps in stages.DEPENDS.items():
            for d in deps:
                assert first_ok[d] < first_ok[sid], (d, sid)
        # Maintenance IO: registered, first checks ran, setup states are real
        rep = done["report"]
        assert rep["outcome"] in ("DELIVERED", "DELIVERED_WITH_ISSUES") and rep["url"] and rep["deployment"]["health"]["healthy"]
        assert rep["maintenance"]["registered"] and any(c["setup"] == "active" for c in rep["maintenance"]["components"])
        assert done["monitoring"]["first_check"]["ok"]
        # SEO: the initial audit ran and the requested schedule exists (and nothing else)
        seo = done["monitoring"]["seo"]
        assert seo["audit"]["status"] in ("succeeded", "partial") and seo["audit"]["health"] is not None
        assert seo["schedule"]["frequency"] == "weekly" and seo["schedule"]["timezone"] == "Asia/Kolkata" and "Miso" in seo["automation"]
        with Session(b.engine) as s:
            assert len(s.exec(select(MaintSeoSchedule)).all()) == 1 and len(s.exec(select(MaintSeoAudit)).all()) == 1
        # the canonical state, assembled from the sources
        st = b.c.get(f"{B}/runs/{r['id']}/state", headers=b.auth()).json()
        assert STATE_KEYS <= set(st)
        assert st["quality_gate_status"] == "APPROVED" and st["deployment_status"] == "LIVE" and st["maintenance_registration_status"] == "REGISTERED"
        assert st["seo_configuration_status"] == "SCHEDULED" and st["seo_last_audit_status"] in ("succeeded", "partial") and st["blueprint_version"] == 1
        assert st["test_results"]["not_run"] == ["typescript_compile"] and not st["blockers"] and st["audit_events"] > 10
        # each specialist got a validated handoff contract
        h = done["tasks"]["backend"]["handoff"]
        assert h["allowed_tools"] and h["acceptance_criteria"] and h["scope"].startswith("Backend") and h["context"]["endpoints"]

    def test_seo_stays_off_unless_requested(self, b, monkeypatch):
        monkeypatch.setattr(gemini_client, "call_gemini", ScriptedGemini())
        done = post(b, f"/runs/{start(b)['id']}/approve-release").json()
        g = gates(done)
        assert g["seo"]["status"] == "SKIPPED" and "Not requested" in g["seo"]["detail"]
        assert g["maintenance"]["status"] == "APPROVED" and g["delivery"]["status"] == "APPROVED"
        with Session(b.engine) as s:
            assert not s.exec(select(MaintSeoAudit)).all() and not s.exec(select(MaintSeoSchedule)).all()
        st = b.c.get(f"{B}/runs/{done['id']}/state", headers=b.auth()).json()
        assert st["seo_last_audit_status"] == "NONE"

    def test_defect_goes_back_and_integration_waits_for_both_sides(self, b, monkeypatch):
        monkeypatch.setattr(gemini_client, "call_gemini", ScriptedGemini(backend_omit="GET /api/v1/customers"))
        r = start(b)
        be = reviews(b, r["id"], "backend")
        assert [x["decision"] for x in be] == ["CHANGES_REQUESTED", "APPROVED"]
        assert be[0]["next_owner"] == "backend" and any("GET /api/v1/customers" in f for f in be[0]["required_fixes"]) and be[0]["failed_criteria"]
        assert be[1]["retry_count"] == 1
        # integration was only reviewed once both sides were approved
        allr = reviews(b, r["id"])
        first_integration = next(x["id"] for x in allr if x["stage"] == "integration")
        assert first_integration > be[1]["id"]
        assert gates(r)["backend"]["history"][-1]["to"] == "APPROVED" and any(h["to"] == "RETESTING" for h in gates(r)["backend"]["history"])

    def test_integration_fix_reopens_the_approved_stage(self, b, monkeypatch):
        monkeypatch.setattr(gemini_client, "call_gemini", ScriptedGemini(frontend_bad_call=True))
        r = start(b)
        assert [x["decision"] for x in reviews(b, r["id"], "integration")] == ["CHANGES_REQUESTED", "APPROVED"]
        fe = gates(r)["frontend"]
        assert [x["decision"] for x in reviews(b, r["id"], "frontend")] == ["APPROVED", "APPROVED"]  # its own checks passed both times …
        assert any(h["to"] == "RETESTING" and "changing again" in h["why"] for h in fe["history"])  # … but the change re-opened it
        integ = gates(r)["integration"]
        assert any(h["to"] == "PENDING" and "Invalidated" in h["why"] for h in integ["history"])

    def test_budget_exhausted_blocks_and_deployment_never_opens(self, b, monkeypatch):
        monkeypatch.setenv("BOSS_MAX_RETRIES", "2")
        monkeypatch.setattr(gemini_client, "call_gemini", ScriptedGemini(backend_omit="GET /api/v1/customers", backend_always_omit=True))
        r = start(b)
        g = gates(r)
        assert r["status"] == "BLOCKED" and g["backend"]["status"] == "BLOCKED"
        assert all(g[s]["status"] == "PENDING" for s in ("deployment", "maintenance", "seo", "delivery"))
        last = reviews(b, r["id"], "backend")[-1]
        assert last["decision"] == "BLOCKED" and last["next_owner"] == "user"
        st = b.c.get(f"{B}/runs/{r['id']}/state", headers=b.auth()).json()
        assert {x["stage"] for x in st["blockers"]} >= {"backend", "escalation"} and st["deployment_status"] == "NOT_DEPLOYED"

    def test_keep_preview_and_rollback_are_recorded(self, b, monkeypatch):
        monkeypatch.setattr(gemini_client, "call_gemini", ScriptedGemini())
        kept = post(b, f"/runs/{start(b)['id']}/keep-preview").json()
        g = gates(kept)
        assert g["deployment"]["status"] == "SKIPPED" and g["maintenance"]["status"] == "SKIPPED" and kept["report"]["outcome"] == "PREVIEW_ONLY"
        with Session(b.engine) as s:
            assert s.exec(select(BossReview).where(BossReview.run_id == kept["id"])).all()
        d = b.c.get(f"{B}/workflow").json()
        assert [x["id"] for x in d["stages"]] == stages.STAGE_IDS and "SUBMITTED_FOR_REVIEW" in d["gate_states"]


class TestDiscoveryHandoff:
    """Blueprint.io's discovery → the Boss: the agents get the requirements and Bolt's intake records them."""

    SPEC = ("- Overview & objective · Business purpose: Run my own business better\n"
            "- Audience & roles · Primary users: My team or staff\n"
            "- Sign-in & access · Sign-in: Email and password (assumed from the description)\n"
            "- Deployment · Hosting: Aakaar Cloud (recommended) (chosen by the AI)")

    def test_spec_reaches_the_agents_and_the_intake_gate(self, b, monkeypatch):
        from app.agents.boss import specialists

        monkeypatch.setattr(gemini_client, "call_gemini", ScriptedGemini())
        seen = {}
        real_bp, real_be = specialists.run_blueprint, specialists.run_backend

        async def spy_bp(task_id, project_id, user_id, requirement, feedback):
            seen["blueprint"] = requirement
            return await real_bp(task_id, project_id, user_id, requirement, feedback)

        async def spy_be(task_id, bp, requirement, feedback):
            seen["backend"] = requirement
            return await real_be(task_id, bp, requirement, feedback)

        monkeypatch.setattr(specialists, "run_blueprint", spy_bp)
        monkeypatch.setattr(specialists, "run_backend", spy_be)
        disc = {"spec_text": self.SPEC, "assumptions": ["Sign-in: Email and password"], "approved": True, "answered": 5}
        r = start(b, {"discovery": disc})
        assert r["status"] == "AWAITING_RELEASE", r["transitions"]
        for agent in ("blueprint", "backend"):
            assert "Approved requirements" in seen[agent] and "Primary users: My team or staff" in seen[agent] and "don't ask again" in seen[agent]
            assert "(assumed from the description)" in seen[agent]  # assumptions stay labelled
        intake = reviews(b, r["id"], "intake")[-1]
        assert intake["decision"] == "APPROVED" and any("Discovery requirements approved by the user" in c for c in intake["passed_criteria"])
        assert intake["known_limitations"] == ["Assumption: Sign-in: Email and password"]
        assert gates(r)["blueprint"]["status"] == "APPROVED"  # and Bolt still gates the blueprint
        st = b.c.get(f"{B}/runs/{r['id']}/state", headers=b.auth()).json()
        assert st["requirements"]["options"]["discovery"]["approved"] is True

    def test_a_short_prompt_with_discovery_isnt_too_vague(self, b, monkeypatch):
        monkeypatch.setattr(gemini_client, "call_gemini", ScriptedGemini())
        r = start(b, {"discovery": {"spec_text": self.SPEC, "approved": False, "answered": 4}}, requirement="sales CRM")
        assert gates(r)["intake"]["status"] == "APPROVED" and r["status"] == "AWAITING_RELEASE"
        assert any("provided (not approved)" in c for c in reviews(b, r["id"], "intake")[-1]["passed_criteria"])
