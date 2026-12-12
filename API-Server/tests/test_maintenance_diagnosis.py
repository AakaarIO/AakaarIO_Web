# tests/test_maintenance_diagnosis.py
#
# Maintenance IO diagnosis (app/maintenance/diagnosis.py), offline and fast:
#   rules()         the rule table: one case per kind of signal
#   with_signals()  cross-signal correlation (shared root cause, failing provider ...)
#   ai()            the optional AI hypothesis, with a fake provider (no network, no key)
#
# Run:  python -m pytest tests/test_maintenance_diagnosis.py -q

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace

import httpx
import pytest

from app.maintenance import diagnosis

LAST_STEP = "Run a verification check once you've made a change."
RELEASE = {"id": "rel_1234567890abcdef", "commit": "abc1234def5678", "live_at": "2026-12-01T10:00:00Z"}


def _inputs(key, detail="", evidence=None, category="availability", affected=None, title="Something is wrong"):
    comp = SimpleNamespace(name="Main site")
    inc = SimpleNamespace(occurrences=3, first_seen=datetime(2026, 12, 1, 10, 5, tzinfo=timezone.utc), dedupe_key=f"p1:c1:{key}", category=category)
    f = {"key": key, "title": title, "category": category, "detail": detail, "affected": affected}
    check = SimpleNamespace(evidence=evidence or {})
    return comp, inc, f, check


def run_rules(key, detail="", evidence=None, release=None, **kw):
    comp, inc, f, check = _inputs(key, detail, evidence, **kw)
    return diagnosis.rules(SimpleNamespace(), comp, inc, f, check, release)


# ── rules(): invariants that must hold for EVERY kind of signal ─────────────
ALL_KEYS = [
    "uptime:down", "uptime:http", "api:auth", "api:slow", "perf:lcp", "api:schema", "ssl:expiring", "security:headers",
    "frontend:errors", "deploy:failed", "commerce:low_stock", "commerce:sku:1", "commerce:orders", "commerce:missing_price",
    "commerce:connection", "heartbeat:job:failed", "heartbeat:job:missed", "content:home", "dns:a", "port:5432",
    "usage:budget", "usage:forecast", "usage:runaway", "usage:spike", "usage:429", "usage:errors", "usage:billed", "usage:quota",
    "usage:unknown", "domain:expiring", "totally:unknown",
]


@pytest.mark.parametrize("key", ALL_KEYS)
@pytest.mark.parametrize("release", [None, RELEASE])
def test_every_rule_returns_a_complete_diagnosis(key, release):
    d = run_rules(key, release=release, evidence={"routes": [{"route": "/", "status": 500}]})
    assert d["engine"] == "rules"
    assert d["hypotheses"], key
    for h in d["hypotheses"]:
        assert h["confidence"] in ("low", "medium", "high"), (key, h)
        assert h["cause"] and h["why"], (key, h)
    assert d["summary"] == d["hypotheses"][0]["cause"]
    assert d["next_steps"][-1] == LAST_STEP
    assert len(d["next_steps"]) == len(set(d["next_steps"]))  # no duplicates
    assert d["facts"][0].startswith("Main site reported:")
    assert set(d["can_repair"]) <= {"rollback_release"}
    if release:
        assert d["release"]["commit"] == "abc1234def5678"
        assert any("abc1234def5" in f for f in d["facts"])
    else:
        assert d["release"] is None


def test_unknown_signal_is_honest_about_not_knowing():
    d = run_rules("totally:unknown")
    assert d["hypotheses"][0]["cause"] == "Not enough information for a specific cause."
    assert d["hypotheses"][0]["confidence"] == "low"


# ── rules(): specific behaviour ─────────────────────────────────────────────
@pytest.mark.parametrize("detail,expect,conf", [
    ("DNS lookup failed for shop.example.com", "DNS records", "high"),
    ("Could not resolve host", "DNS records", "high"),
    ("TLS handshake failed", "TLS certificate", "high"),
    ("certificate has expired", "TLS certificate", "high"),
    ("Request timed out after 10s", "overloaded or stuck", "medium"),
    ("No response from server", "overloaded or stuck", "medium"),
    ("Connection refused", "server or application is down", "medium"),
])
def test_down_causes_by_error_text(detail, expect, conf):
    d = run_rules("uptime:down", detail=detail)
    assert expect in d["hypotheses"][0]["cause"]
    assert d["hypotheses"][0]["confidence"] == conf


def test_timeout_asks_for_server_metrics_and_gives_two_causes():
    d = run_rules("uptime:down", detail="Request timed out")
    assert len(d["hypotheses"]) == 2 and d["needs"]


def test_a_release_just_before_an_outage_is_the_first_suspect_but_not_certain():
    d = run_rules("uptime:down", detail="Connection refused", release=RELEASE)
    assert "broke the site" in d["hypotheses"][0]["cause"]
    assert d["hypotheses"][0]["confidence"] == "medium"  # a suspicion, never stated as fact


def test_http_500_after_release_offers_rollback():
    ev = {"routes": [{"route": "/checkout", "status": 500}]}
    d = run_rules("uptime:http", evidence=ev, affected="/checkout", release=RELEASE)
    assert d["can_repair"] == ["rollback_release"]
    assert d["hypotheses"][0]["confidence"] == "high"
    assert any("Roll back" in s for s in d["next_steps"])


def test_http_500_without_release_does_not_offer_rollback():
    ev = {"routes": [{"route": "/checkout", "status": 503}]}
    d = run_rules("uptime:http", evidence=ev, affected="/checkout")
    assert d["can_repair"] == [] and d["needs"]


def test_http_404_with_release_is_higher_confidence_and_offers_rollback():
    ev = {"routes": [{"route": "/pricing", "status": 404}]}
    plain = run_rules("uptime:http", evidence=ev, affected="/pricing")
    after = run_rules("uptime:http", evidence=ev, affected="/pricing", release=RELEASE)
    assert plain["hypotheses"][0]["confidence"] == "medium" and plain["can_repair"] == []
    assert after["hypotheses"][0]["confidence"] == "high" and after["can_repair"] == ["rollback_release"]


def test_http_unexpected_status_and_endpoint_evidence():
    d = run_rules("api:http", evidence={"endpoints": [{"endpoint": "/v1/items", "status": 418}]}, affected="/v1/items")
    assert "unexpected status" in d["hypotheses"][0]["cause"] and "418" in d["hypotheses"][0]["why"]


def test_http_with_no_evidence_does_not_crash():
    d = run_rules("uptime:http", evidence={})
    assert d["hypotheses"]


def test_slow_after_release_puts_the_release_first():
    d = run_rules("api:slow", release=RELEASE)
    assert "slower" in d["hypotheses"][0]["cause"] and d["can_repair"] == ["rollback_release"]


def test_frontend_lists_the_most_frequent_errors():
    top = [{"message": "TypeError: x is undefined", "count": 41, "route": "/cart"}, {"message": "Boom", "count": 2}]
    d = run_rules("frontend:errors", evidence={"top_errors": top}, release=RELEASE)
    assert any("×41" in f and "/cart" in f for f in d["facts"])
    assert any("×2" in f and "(?)" in f for f in d["facts"])  # missing route shown as ?
    assert d["can_repair"] == ["rollback_release"]


def test_commerce_inventory_never_offers_to_change_stock():
    d = run_rules("commerce:low_stock")
    assert any("never changes inventory" in s for s in d["next_steps"])
    assert d["can_repair"] == []


def test_heartbeat_failed_vs_missed():
    failed = run_rules("heartbeat:backup:failed")
    missed = run_rules("heartbeat:backup:missed")
    assert "ran but failed" in failed["hypotheses"][0]["cause"]
    assert "stopped running" in missed["hypotheses"][0]["cause"] and len(missed["hypotheses"]) == 2


def test_content_change_after_release_is_more_likely_a_bad_deploy():
    a = run_rules("content:home")
    b = run_rules("content:home", release=RELEASE)
    assert a["hypotheses"][1]["confidence"] == "low" and b["hypotheses"][1]["confidence"] == "medium"
    assert b["can_repair"] == ["rollback_release"]


@pytest.mark.parametrize("key,expect", [
    ("usage:budget", "Usage grew"), ("usage:forecast", "Usage grew"), ("usage:runaway", "stuck in a loop"),
    ("usage:spike", "traffic surge"), ("usage:429", "rate limit"), ("usage:errors", "failing (5xx)"),
    ("usage:billed", "billed"), ("usage:quota", "credit / quota"), ("usage:other", "can't be read"),
])
def test_usage_rules(key, expect):
    assert expect in run_rules(key)["hypotheses"][0]["cause"]


# ── with_signals(): correlation ─────────────────────────────────────────────
def _sig(related=(), failing=(), usage=None):
    return {"window_min": 30, "related_incidents": list(related), "failing_components": list(failing), "api_usage": usage}


def _rel(title="DNS lookup failed", key="dns:a", component="dns", category="availability", severity="critical"):
    return {"id": "i2", "title": title, "category": category, "severity": severity, "status": "open", "key": key, "component": component, "first_seen": "x"}


def _inc(key="uptime:down", category="availability"):
    return SimpleNamespace(dedupe_key=f"p1:c1:{key}", category=category)


def _base():
    return {"summary": "old", "facts": ["f1"], "hypotheses": [{"cause": "Not enough information for a specific cause.", "confidence": "low", "why": "-"}]}


def test_no_signals_changes_nothing_important():
    d = diagnosis.with_signals(_base(), _sig(), _inc())
    assert d["facts"] == ["f1"] and d["hypotheses"] == _base()["hypotheses"] and d["summary"] == "old"


def test_dns_problem_elsewhere_is_named_as_shared_root_cause():
    d = diagnosis.with_signals(_base(), _sig(related=[_rel()]), _inc())
    assert d["hypotheses"][0]["confidence"] == "high" and "shared root cause" in d["hypotheses"][0]["cause"]
    assert d["summary"] == d["hypotheses"][0]["cause"]
    assert all(h["cause"] != "Not enough information for a specific cause." for h in d["hypotheses"])  # placeholder dropped
    assert any("1 other incident" in f for f in d["facts"])


def test_dns_incident_itself_is_not_blamed_on_dns():
    d = diagnosis.with_signals(_base(), _sig(related=[_rel()]), _inc("dns:a"))
    assert not any("shared root cause" in h["cause"] for h in d["hypotheses"])


def test_two_different_components_failing_together_suggest_one_cause():
    rel = [_rel(title="Slow API", key="api:slow", component="api", category="performance", severity="warning"),
           _rel(title="Frontend errors", key="frontend:errors", component="frontend", category="frontend", severity="warning")]
    d = diagnosis.with_signals(_base(), _sig(related=rel, failing=["API", "Web"]), _inc())
    assert "One shared cause" in d["hypotheses"][0]["cause"] and d["hypotheses"][0]["confidence"] == "medium"
    assert any("Also failing right now: API, Web" in f for f in d["facts"])


def test_failing_external_provider_is_named():
    usage = {"calls": 100, "failed": 40, "failed_pct": 40.0, "by_provider": {"openai": 35, "stripe": 5}}
    d = diagnosis.with_signals(_base(), _sig(usage=usage), _inc())
    assert any("openai" in h["cause"] for h in d["hypotheses"])
    assert any("40.0%" in f for f in d["facts"])


def test_provider_hypothesis_needs_enough_calls_and_failures():
    few = {"calls": 5, "failed": 5, "failed_pct": 100.0, "by_provider": {"openai": 5}}
    low = {"calls": 100, "failed": 2, "failed_pct": 2.0, "by_provider": {"openai": 2}}
    for u in (few, low):
        d = diagnosis.with_signals(_base(), _sig(usage=u), _inc())
        assert not any("external provider" in h["cause"] for h in d["hypotheses"])


def test_usage_incident_during_outage_is_explained_as_retries():
    rel = [_rel(title="Site down", key="uptime:down", component="uptime", category="availability")]
    d = diagnosis.with_signals(_base(), _sig(related=rel), _inc("usage:spike", category="cost"))
    assert any("Retries triggered by the outage" in h["cause"] for h in d["hypotheses"])


def test_with_signals_does_not_modify_its_input():
    base = _base()
    diagnosis.with_signals(base, _sig(related=[_rel()]), _inc())
    assert base == _base()


# ── ai(): the optional AI hypothesis, with a fake provider ───────────────────
class _FakeResp:
    def __init__(self, status=200, body=None, bad_json=False):
        self.status_code, self._body, self._bad = status, body, bad_json

    def json(self):
        if self._bad:
            raise ValueError("not json")
        return self._body


def _fake_client(monkeypatch, resp=None, exc=None, seen=None):
    class Client:
        def __init__(self, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, url, json=None, headers=None):
            if seen is not None:
                seen.update({"url": url, "json": json, "headers": headers})
            if exc:
                raise exc
            return resp

    monkeypatch.setattr(diagnosis.httpx, "AsyncClient", Client)


def _with_key(monkeypatch, key="sk-test-123"):
    import app.core.config as cfg

    monkeypatch.setattr(cfg, "OPENROUTER_API_KEY", key)


INCIDENT = {"title": "Site down", "category": "availability", "severity": "critical", "environment": "production", "affected": "/",
            "first_seen": "t", "last_seen": "t", "occurrences": 3, "diagnosis": {"facts": ["f"], "release": None}}
CHECKS = [{"ok": False, "summary": "down", "status_code": 500, "latency_ms": 12, "checked_at": "t", "findings": [{"title": "Down"}]}]


def run_ai():
    return asyncio.run(diagnosis.ai(INCIDENT, CHECKS))


def _ok_body(text):
    return {"choices": [{"message": {"content": text}}]}


def test_ai_without_a_key_explains_how_to_enable_it(monkeypatch):
    _with_key(monkeypatch, "")
    with pytest.raises(RuntimeError, match="OPENROUTER_API_KEY"):
        run_ai()


def test_ai_good_answer_is_validated_clipped_and_labelled(monkeypatch):
    _with_key(monkeypatch)
    answer = ('{"summary": "' + "S" * 900 + '", "probable_causes": ['
              '{"cause": "Bad deploy", "confidence": "high", "based_on": "500 after release"},'
              '{"cause": "Odd", "confidence": "certain!!", "based_on": "x"},'
              '"not a dict", {"cause": "c3", "confidence": "low", "based_on": "y"}, {"cause": "c4", "confidence": "low", "based_on": "z"}],'
              '"next_steps": ["one", 5, "two", "3", "4", "5", "6"], "needs": ["logs", null]}')
    seen = {}
    _fake_client(monkeypatch, _FakeResp(200, _ok_body(answer)), seen=seen)
    out = run_ai()
    assert out["engine"] == "ai" and "verify before acting" in out["label"]
    assert len(out["summary"]) == 400  # clipped
    # only the first 3 entries are looked at; a malformed one is skipped; an unknown confidence becomes "low"
    assert [h["cause"] for h in out["hypotheses"]] == ["Bad deploy", "Odd"]
    assert [h["confidence"] for h in out["hypotheses"]] == ["high", "low"]
    assert out["next_steps"] == ["one", "two", "3", "4"]  # first 5 entries looked at; the number 5 is not a string, so it is dropped
    assert out["needs"] == ["logs"]
    # the evidence goes in as fenced DATA, and the key goes in the header only
    user_msg = seen["json"]["messages"][1]["content"]
    assert user_msg.startswith("<evidence>") and user_msg.rstrip().endswith("</evidence>")
    assert "untrusted DATA" in seen["json"]["messages"][0]["content"]
    assert seen["headers"]["Authorization"] == "Bearer sk-test-123" and "sk-test-123" not in user_msg


def test_ai_accepts_json_wrapped_in_a_markdown_fence(monkeypatch):
    _with_key(monkeypatch)
    _fake_client(monkeypatch, _FakeResp(200, _ok_body('```json\n{"summary": "ok", "probable_causes": []}\n```')))
    assert run_ai()["summary"] == "ok"


@pytest.mark.parametrize("resp,exc,match", [
    (_FakeResp(429), None, "rate-limited"),
    (_FakeResp(500), None, "HTTP 500"),
    (_FakeResp(401), None, "HTTP 401"),
    (_FakeResp(200, bad_json=True), None, "Unexpected answer"),
    (_FakeResp(200, {"choices": []}), None, "Unexpected answer"),
    (_FakeResp(200, _ok_body("sorry, I cannot help")), None, "usable diagnosis"),
    (_FakeResp(200, _ok_body('{"probable_causes": []}')), None, "usable diagnosis"),
    (None, httpx.ConnectError("boom"), "Couldn't reach"),
    (None, httpx.ReadTimeout("slow"), "Couldn't reach"),
])
def test_ai_failures_become_clear_messages(monkeypatch, resp, exc, match):
    _with_key(monkeypatch)
    _fake_client(monkeypatch, resp, exc)
    with pytest.raises(RuntimeError, match=match):
        run_ai()


def test_ai_error_messages_never_leak_the_key(monkeypatch):
    _with_key(monkeypatch, "sk-secret-999")
    _fake_client(monkeypatch, None, httpx.ConnectError("sk-secret-999 in url"))
    with pytest.raises(RuntimeError) as e:
        run_ai()
    assert "sk-secret-999" not in str(e.value)
