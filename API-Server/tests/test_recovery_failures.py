# tests/test_recovery_failures.py
#
# Deploy → detect → Miso/Bolt repair, with failures injected where the happy
# path test (test_maintenance.TestDefinitionOfDone) doesn't go:
#
#   - a fix is shipped while the rollback proposal waits for approval
#     (approving it later must not undo the fix)                       BUG-020
#   - two admins approve the same rollback at the same moment          BUG-021
#   - Deployer.io refuses the rollback mid-repair
#   - the rollback release fails to go live
#
# Real Site Host deploys, real checks through the app's own routing; only the
# injected faults are fakes.

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

from app.maintenance import crew_tools
from app.sitehost.engine import DeployError
from tests.test_maintenance import PAGE, S, connected_shop, run_all, w  # noqa: F401  (fixture)

GOOD = {"index.html": PAGE, "about.html": "<!doctype html><h1>About us</h1>"}


def incident_with_rollback(w):  # noqa: F811
    """A shop whose newest release broke /about.html; a rollback is proposed."""
    proj = connected_shop(w, GOOD)
    pid = proj["id"]
    up = next(c for c in w.get(f"/projects/{pid}/components").json()["components"] if c["kind"] == "uptime")
    w.patch(f"/projects/{pid}/components/{up['id']}", {"config": {"routes": ["/", "/about.html"], "keyword": ""}})
    assert w.post(f"/projects/{pid}/members", {"email": "bob@example.com", "role": "admin"}).status_code == 200
    run_all(w, pid)
    bad = w.deploy({"index.html": PAGE})
    run_all(w, pid, {"uptime"})
    run_all(w, pid, {"uptime"})
    inc = w.get(f"/projects/{pid}/incidents?status=open").json()["incidents"][0]
    rb = next(r for r in w.get(f"/projects/{pid}/incidents/{inc['id']}").json()["repairs"] if r["action"] == "rollback_release")
    return pid, inc, rb, bad


def live_release(w):  # noqa: F811
    targets = w.c.get(f"{S}/projects/shop/targets", headers=w.auth()).json()["targets"]
    return next(t for t in targets if t["env"] == "production")["active_deployment_id"]


def repair(w, pid, rid):  # noqa: F811
    return next(r for r in w.get(f"/projects/{pid}/repairs").json()["repairs"] if r["id"] == rid)


def test_a_fix_shipped_before_approval_is_not_rolled_back(w):  # noqa: F811
    pid, inc, rb, bad = incident_with_rollback(w)
    fix = w.deploy(GOOD)  # the developer ships a fix before anyone approves the rollback
    assert live_release(w) == fix["id"]
    r = w.post(f"/projects/{pid}/repairs/{rb['id']}/approve", who="bob")
    assert live_release(w) == fix["id"], "approving a stale rollback replaced the newer fix"
    final = repair(w, pid, rb["id"])
    assert final["status"] == "failed" and "changed" in (final["result"].get("error") or ""), (r.text, final)


def test_two_admins_approving_at_once_run_the_rollback_once(w, monkeypatch):  # noqa: F811
    pid, inc, rb, bad = incident_with_rollback(w)
    calls = []
    real = crew_tools.call

    def counting(agent, tool, *a, **k):
        if tool == "rollback_release":
            calls.append(tool)
        return real(agent, tool, *a, **k)

    monkeypatch.setattr(crew_tools, "call", counting)
    with ThreadPoolExecutor(2) as pool:
        codes = list(pool.map(lambda who: w.post(f"/projects/{pid}/repairs/{rb['id']}/approve", who=who).status_code, ["alice", "bob"]))
    assert sorted(codes) == [200, 409], codes
    assert calls == ["rollback_release"], calls
    texts = [a["text"] for a in w.get(f"/projects/{pid}/activity").json()["activity"]]
    assert sum(t.startswith("Approved:") for t in texts) == 1 and sum(t.startswith("Executing:") for t in texts) == 1


def test_deployer_refusing_the_rollback_leaves_the_site_and_reopens_the_incident(w, monkeypatch):  # noqa: F811
    pid, inc, rb, bad = incident_with_rollback(w)

    def refuse(agent, tool, *a, **k):
        raise DeployError("ROLLBACK_UNAVAILABLE", "That release's files were pruned.", 409)

    monkeypatch.setattr(crew_tools, "call", refuse)
    w.post(f"/projects/{pid}/repairs/{rb['id']}/approve", who="bob")
    final = repair(w, pid, rb["id"])
    assert final["status"] == "failed" and "refused" in final["result"]["error"]
    assert live_release(w) == bad["id"]  # nothing changed
    assert w.get(f"/projects/{pid}/incidents/{inc['id']}").json()["status"] == "open"
    inbox = w.get("/notifications", who="bob").json()["items"]
    assert any("a person needs to look at it" in (n.get("body") or n.get("text") or "") or "Repair failed" in n["title"] for n in inbox), inbox[:3]


def test_a_rollback_that_does_not_go_live_is_reported_not_claimed(w, monkeypatch):  # noqa: F811
    pid, inc, rb, bad = incident_with_rollback(w)
    from app.sitehost import engine as site

    monkeypatch.setattr(crew_tools, "call", lambda *a, **k: {"status": "QUEUED"})  # accepted, but…
    real_get = site.get_deployment
    monkeypatch.setattr(site, "get_deployment", lambda uid, dep_id: {**real_get(uid, dep_id), "status": "FAILED"})  # …it fails
    w.post(f"/projects/{pid}/repairs/{rb['id']}/approve", who="bob")
    final = repair(w, pid, rb["id"])
    assert final["status"] == "failed" and "didn't go live" in final["result"]["error"]
    assert live_release(w) == bad["id"]
    assert w.get(f"/projects/{pid}/incidents/{inc['id']}").json()["status"] == "open"


# ── Bolt's code fixes: approval races ─────────────────────────────────────────
from app.maintenance import bolt as bolt_agent  # noqa: E402
from tests.test_maintenance import GOOD as FIX, FakeModel, broken_pricing  # noqa: E402


def test_approving_an_approach_twice_at_once_starts_one_implementation(w, monkeypatch):  # noqa: F811
    pid, _, inc = broken_pricing(w)
    model = FakeModel([FIX, FIX, FIX])
    monkeypatch.setattr(bolt_agent, "_llm", model)
    t = w.post(f"/projects/{pid}/incidents/{inc['id']}/handoff").json()
    asked = len(model.prompts)  # the plan was already asked for
    with ThreadPoolExecutor(2) as pool:
        codes = list(pool.map(lambda who: w.post(f"/projects/{pid}/tasks/{t['id']}/approve-approach", who=who).status_code, ["alice", "bob"]))
    assert sorted(codes) == [200, 409], codes
    t = w.get(f"/projects/{pid}/tasks/{t['id']}").json()
    assert [a["kind"] for a in t["approvals"]] == ["approach"] and len(t["attempts"]) == 1, (t["approvals"], len(t["attempts"]))
    assert len(model.prompts) - asked == 1  # one implementation attempt, not two


def test_declining_while_publishing_cannot_contradict_production(w, monkeypatch):  # noqa: F811
    pid, _, inc = broken_pricing(w)
    monkeypatch.setattr(bolt_agent, "_llm", FakeModel([FIX]))
    t = w.post(f"/projects/{pid}/incidents/{inc['id']}/handoff").json()
    t = w.post(f"/projects/{pid}/tasks/{t['id']}/approve-approach").json()
    assert t["status"] == "AWAITING_APPROVAL"
    seen = {}
    real_wait = bolt_agent._wait

    def slow_wait(owner, dep_id):  # a second admin clicks Decline while the deploy is in flight
        seen["decline"] = w.post(f"/projects/{pid}/tasks/{t['id']}/decline", who="alice").status_code
        return real_wait(owner, dep_id)

    monkeypatch.setattr(bolt_agent, "_wait", slow_wait)
    r = w.post(f"/projects/{pid}/tasks/{t['id']}/publish")
    assert seen["decline"] == 409, seen
    final = w.get(f"/projects/{pid}/tasks/{t['id']}").json()
    assert r.status_code == 200 and final["status"] == "COMPLETE", (r.text[:300], final["status"])
