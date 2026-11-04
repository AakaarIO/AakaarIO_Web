"""Outbox -> ORION relay: ordering, batching, idempotency, rollup, backoff (ported from aakaarandorion)."""
import json

import httpx
import pytest
from sqlmodel import Session, delete, select

import app.workers.outbox_relay as relay
from app.models import engine
from app.models.integration import IntegrationOutbox
from app.services.outbox import emit, scrub


@pytest.fixture
def fresh_outbox(monkeypatch):
    with Session(engine) as s:
        s.exec(delete(IntegrationOutbox))
        s.commit()
    monkeypatch.setattr(relay, "ORION_INGEST_URL", "https://orion.test/api/v1/ingest/events")
    monkeypatch.setattr(relay, "ORION_INGEST_API_KEY", "orion_test_key")
    monkeypatch.setattr(relay, "_backoff_until", 0.0)
    monkeypatch.setattr(relay, "_failures", 0)
    yield


def _install(monkeypatch, handler):
    seen = []

    def wrapped(request: httpx.Request):
        seen.append(request)
        return handler(request)

    monkeypatch.setattr(relay, "_client", httpx.Client(transport=httpx.MockTransport(wrapped)))
    return seen


def _emit(n, event_type="user.registered", tenant="t1"):
    with Session(engine) as s:
        for i in range(n):
            emit(s, event_type, tenant_key=tenant, subject=("user", tenant),
                 payload={"i": i, "password": "never-sent", "model": "m", "agent": "a",
                          "input_tokens": 10, "output_tokens": 5})
        s.commit()


def test_denied_fields_are_scrubbed():
    assert scrub({"a": 1, "password": "x", "nested": {"OTP": 1, "ok": 2}}) == {"a": 1, "nested": {"ok": 2}}


def test_relay_sends_in_order_with_key_and_marks_sent(fresh_outbox, monkeypatch):
    seen = _install(monkeypatch, lambda r: httpx.Response(202, json={"accepted": 3, "rejected": []}))
    _emit(3)
    assert relay.relay_once() == 3
    req = seen[0]
    assert req.headers["X-API-Key"] == "orion_test_key" and req.headers["Idempotency-Key"]
    events = json.loads(req.content)["events"]
    assert [e["payload"]["i"] for e in events] == [0, 1, 2]
    assert all("password" not in e["payload"] for e in events)
    with Session(engine) as s:
        assert all(r.sent_at for r in s.exec(select(IntegrationOutbox)))
    assert relay.relay_once() == 0


def test_failure_keeps_rows_and_backs_off(fresh_outbox, monkeypatch):
    _install(monkeypatch, lambda r: httpx.Response(503))
    _emit(2)
    assert relay.relay_once() == 0
    with Session(engine) as s:
        rows = list(s.exec(select(IntegrationOutbox)))
    assert all(r.sent_at is None and r.attempts == 1 for r in rows)
    assert relay.relay_once() == 0  # still backing off: no request made


def test_retry_reuses_idempotency_key(fresh_outbox, monkeypatch):
    calls = []
    responses = iter([httpx.Response(500), httpx.Response(202, json={})])
    seen = _install(monkeypatch, lambda r: next(responses))
    _emit(2)
    relay.relay_once()
    monkeypatch.setattr(relay, "_backoff_until", 0.0)
    relay.relay_once()
    assert seen[0].headers["Idempotency-Key"] == seen[1].headers["Idempotency-Key"]


def test_llm_usage_rolled_up_per_user_minute(fresh_outbox, monkeypatch):
    seen = _install(monkeypatch, lambda r: httpx.Response(202, json={}))
    _emit(5, event_type="llm.usage")
    assert relay.relay_once() == 5
    events = json.loads(seen[0].content)["events"]
    assert len(events) == 1
    assert events[0]["payload"]["calls"] == 5 and events[0]["payload"]["input_tokens"] == 50


def test_rejected_events_are_not_resent_forever(fresh_outbox, monkeypatch):
    def handler(request):
        ev = json.loads(request.content)["events"][0]
        return httpx.Response(202, json={"rejected": [{"event_id": ev["event_id"], "reason": "schema"}]})

    _install(monkeypatch, handler)
    _emit(1)
    assert relay.relay_once() == 1
    with Session(engine) as s:
        row = s.exec(select(IntegrationOutbox)).one()
    assert row.sent_at is not None and row.last_error == "schema"


def test_backlog_reports_depth(fresh_outbox):
    _emit(4)
    b = relay.backlog()
    assert b["depth"] == 4 and b["oldest_unsent_seconds"] is not None
