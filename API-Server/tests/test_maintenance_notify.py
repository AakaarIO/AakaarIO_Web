# tests/test_maintenance_notify.py
#
# Maintenance IO notifications (app/maintenance/notify.py), offline. Nothing is
# really sent: web requests are recorded by a fake, and email is "not configured".
#
#   quiet hours · message text · signed webhooks · channel set-up and checks ·
#   who gets what · severity filters · "once per event" · reminders · inbox
#
# Run:  python -m pytest tests/test_maintenance_notify.py -q

from __future__ import annotations

import hashlib
import hmac
import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from sqlmodel import select

from app.maintenance import netguard, notify
from app.maintenance.models import MaintChannel, MaintIncident, MaintNotice, MaintProject, utcnow
from tests.test_maintenance import M, w  # noqa: F401  (the shared test world)


# ── helpers ─────────────────────────────────────────────────────────────────
class Sent(list):
    """The list of recorded requests, plus a `plan` dict to make the fake fail or change its answer."""

    def __init__(self):
        super().__init__()
        self.plan = {"fail_hosts": set(), "status": 200}


@pytest.fixture
def net(monkeypatch):
    """Record every outgoing web request instead of sending it; every host counts as public."""
    sent = Sent()
    plan = sent.plan

    def fake_fetch(url, method="GET", headers=None, body=None, **kw):
        host = url.split("//", 1)[1].split("/", 1)[0]
        if host in plan["fail_hosts"]:
            raise RuntimeError("network exploded")
        sent.append({"url": url, "method": method, "headers": headers or {}, "body": body})
        return netguard.Fetched(url=url, status=plan["status"])

    monkeypatch.setattr(netguard, "fetch", fake_fetch)
    monkeypatch.setattr(netguard, "resolve_public", lambda host: ["93.184.216.34"])
    return sent


def make_project(w):
    r = w.post("/projects", {"name": "Store", "url": "https://store.example.com", "project_type": "ecommerce", "components": ["uptime"]})
    assert r.status_code == 201, r.text
    pid = r.json()["id"]
    assert w.post(f"/projects/{pid}/members", {"email": "bob@example.com", "role": "viewer"}).status_code in (200, 201)
    assert w.post(f"/projects/{pid}/members", {"email": "carol@example.com", "role": "admin"}).status_code in (200, 201)
    return pid


def add_channel(w, pid, kind="webhook", **kw):
    body = {"kind": kind, "url": "https://hooks.example.com/abc?token=SECRETTOKEN", **kw}
    r = w.post(f"/projects/{pid}/channels", body)
    assert r.status_code == 201, r.text
    return r.json()


def project_row(w, pid):
    with w.sess() as s:
        return MaintProject.model_validate(s.get(MaintProject, pid).model_dump())


def make_incident(w, pid, severity="warning", status="open", **kw):
    inc = MaintIncident(project_id=pid, dedupe_key=f"{pid}:c:uptime:down", title="Site is down", severity=severity, status=status, **kw)
    with w.sess() as s:
        s.add(inc)
        s.commit()
        s.refresh(inc)
        return MaintIncident.model_validate(inc.model_dump())


def notices(w, **where):
    with w.sess() as s:
        rows = s.exec(select(MaintNotice)).all()
    return [r for r in rows if all(getattr(r, k) == v for k, v in where.items())]


# ── quiet hours ─────────────────────────────────────────────────────────────
def _at(hour):
    return datetime(2026, 12, 1, hour, 30, tzinfo=timezone.utc)


@pytest.mark.parametrize("al,hour,quiet", [
    ({"quiet_start": 22, "quiet_end": 7}, 23, True),    # overnight window, before midnight
    ({"quiet_start": 22, "quiet_end": 7}, 3, True),     # overnight window, after midnight
    ({"quiet_start": 22, "quiet_end": 7}, 7, False),    # the end hour is not quiet
    ({"quiet_start": 22, "quiet_end": 7}, 12, False),
    ({"quiet_start": 9, "quiet_end": 17}, 12, True),    # same-day window
    ({"quiet_start": 9, "quiet_end": 17}, 17, False),
    ({"quiet_start": 9, "quiet_end": 17}, 8, False),
    ({"quiet_start": 5, "quiet_end": 5}, 5, False),     # start == end means no quiet hours
    ({}, 3, False),
    ({"quiet_start": 22}, 23, False),                   # half-set means off
    ({"quiet_start": 22, "quiet_end": 7, "tz_offset_min": 330}, 17, True),   # 17:30 UTC = 23:00 in India
    ({"quiet_start": 22, "quiet_end": 7, "tz_offset_min": 330}, 2, False),   # 02:30 UTC = 08:00 in India
])
def test_quiet_hours(al, hour, quiet):
    assert notify._quiet(SimpleNamespace(alerting=al), _at(hour)) is quiet


def test_quiet_with_no_alerting_settings():
    assert notify._quiet(SimpleNamespace(alerting=None), _at(3)) is False


# ── the message ─────────────────────────────────────────────────────────────
def _inc(**kw):
    base = dict(id="i1", title="Checkout is failing", severity="critical", status="awaiting_approval", impact="Customers can't pay", affected="/checkout",
                detail="HTTP 500", occurrences=4, first_seen=datetime(2026, 12, 1, 10, 0, tzinfo=timezone.utc), diagnosis={})
    base.update(kw)
    return SimpleNamespace(**base)


PROJ = SimpleNamespace(id="p1", name="Shop", environment="production")


def test_message_has_the_important_facts_and_a_link():
    d = {"summary": "Release abc broke checkout", "hypotheses": [{"confidence": "medium"}], "next_steps": ["Roll back"], "can_repair": ["rollback_release"]}
    title, body = notify.compose(PROJ, _inc(diagnosis=d), "opened")
    assert title == "Critical: Checkout is failing"
    for part in ("Project: Shop · /checkout", "4 observations", "Customers can't pay", "Details: HTTP 500",
                 "Probable cause: Release abc broke checkout (hypothesis", "Recommended action: Roll back", "needs your approval",
                 "Status: awaiting approval", "/maintenance?project=p1&incident=i1"):
        assert part in body, part


def test_a_high_confidence_cause_is_not_called_a_hypothesis():
    d = {"summary": "DNS is broken", "hypotheses": [{"confidence": "high"}]}
    _, body = notify.compose(PROJ, _inc(diagnosis=d), "opened")
    assert "Probable cause: DNS is broken" in body and "hypothesis" not in body


def test_message_shows_a_non_production_environment_and_handles_missing_parts():
    staging = SimpleNamespace(id="p1", name="Shop", environment="staging")
    _, body = notify.compose(staging, _inc(affected="", detail="", occurrences=1, impact="", diagnosis={}), "opened")
    assert "Project: Shop (staging)" in body and "see the incident" in body
    assert "Details:" not in body and "observations" not in body and "Probable cause" not in body


@pytest.mark.parametrize("kind,start", [("reopened", "Critical (reopened)"), ("escalated", "Critical — getting worse"), ("resolved", "Resolved:"),
                                       ("reminder", "Still unresolved"), ("awaiting_approval", "Approval needed"), ("repair", "Repair update"), ("unheard-of", "Critical:")])
def test_headlines(kind, start):
    title, _ = notify.compose(PROJ, _inc(), kind)
    assert title.startswith(start)


def test_extra_line_and_resolved_wording():
    _, body = notify.compose(PROJ, _inc(status="resolved"), "resolved", extra="Fixed by rollback.")
    assert "Fixed by rollback." in body and "keep monitoring" in body
    _, body2 = notify.compose(PROJ, _inc(), "opened")
    assert "the fix needs a person" in body2


# ── signed webhooks ─────────────────────────────────────────────────────────
def test_webhook_is_signed_with_the_secret_and_the_signature_matches(net):
    st, why = notify._post("https://hooks.example.com/x", {"a": 1}, secret="s3cret")
    assert (st, why) == ("sent", "")
    req = net[0]
    expected = "sha256=" + hmac.new(b"s3cret", req["body"], hashlib.sha256).hexdigest()
    assert req["headers"]["X-Aakaar-Signature"] == expected and req["method"] == "POST"
    assert json.loads(req["body"]) == {"a": 1}


def test_unsigned_post_has_no_signature_header(net):
    notify._post("https://hooks.example.com/x", {"a": 1})
    assert "X-Aakaar-Signature" not in net[0]["headers"]


@pytest.mark.parametrize("status,result", [(200, "sent"), (204, "sent"), (299, "sent"), (301, "failed"), (404, "failed"), (500, "failed")])
def test_post_result_by_http_status(net, status, result):
    net.plan["status"] = status
    st, why = notify._post("https://hooks.example.com/x", {})
    assert st == result and (why == "" if result == "sent" else why == f"HTTP {status}")


def test_post_reports_a_transport_error(monkeypatch):
    monkeypatch.setattr(netguard, "fetch", lambda *a, **k: netguard.Fetched(url="u", error_kind="timeout", error="timed out"))
    assert notify._post("https://hooks.example.com/x", {}) == ("failed", "timed out")


# ── setting up channels ─────────────────────────────────────────────────────
def test_adding_a_webhook_shows_the_secret_once_and_never_leaks_the_url(w, net):
    pid = make_project(w)
    ch = add_channel(w, pid, "webhook", label="Ops hook")
    assert ch["secret"] and ch["signed"] is True and ch["target"] == "hooks.example.com/…"
    listing = w.get(f"/projects/{pid}/channels")
    assert "SECRETTOKEN" not in listing.text and ch["secret"] not in listing.text and "secret" not in listing.json()["channels"][0]
    with w.sess() as s:  # sealed in the database too
        row = s.exec(select(MaintChannel)).first()
    assert "SECRETTOKEN" not in row.target_enc and ch["secret"] not in row.secret_enc


def test_a_custom_secret_is_used_for_signing(w, net):
    pid = make_project(w)
    add_channel(w, pid, "webhook", secret="my-own-secret")
    proj = project_row(w, pid)
    notify.deliver(proj, None, "test", "t", "b", "critical")
    sig = net[0]["headers"]["X-Aakaar-Signature"]
    assert sig == "sha256=" + hmac.new(b"my-own-secret", net[0]["body"], hashlib.sha256).hexdigest()


@pytest.mark.parametrize("kind,url,message", [
    ("webhook", "http://hooks.example.com/x", "https://"),
    ("webhook", "ftp://hooks.example.com/x", "full http"),
    ("webhook", "https://user:pw@hooks.example.com/x", "credentials"),
    ("webhook", "", "full http"),
    ("slack", "https://evil.example.com/x", "Slack incoming-webhook"),
    ("teams", "https://evil.example.com/x", "Microsoft Teams"),
])
def test_channel_urls_are_checked(w, net, kind, url, message):
    pid = make_project(w)
    r = w.post(f"/projects/{pid}/channels", {"kind": kind, "url": url})
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_URL" and message in r.json()["error"]["message"], r.text


def test_a_channel_that_points_at_a_private_address_is_refused(w, monkeypatch):
    pid = make_project(w)

    def private(host):
        raise netguard.Blocked("non-public address")

    monkeypatch.setattr(netguard, "resolve_public", private)
    r = w.post(f"/projects/{pid}/channels", {"kind": "webhook", "url": "https://internal.example.com/x"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_URL"


@pytest.mark.parametrize("kind,url", [
    ("slack", "https://hooks.slack.com/services/T0/B0/xyz"),
    ("teams", "https://acme.webhook.office.com/webhookb2/abc"),
    ("teams", "https://prod.logic.azure.com/workflows/abc"),
    ("teams", "https://x.powerplatform.com/abc"),
    ("teams", "https://outlook.office.com/webhook/abc"),
])
def test_valid_slack_and_teams_urls_are_accepted(w, net, kind, url):
    pid = make_project(w)
    r = w.post(f"/projects/{pid}/channels", {"kind": kind, "url": url})
    assert r.status_code == 201 and "secret" not in r.json()


def test_email_channels_only_go_to_project_members(w, net):
    pid = make_project(w)
    r = w.post(f"/projects/{pid}/channels", {"kind": "email", "recipients": ["bob@example.com", "stranger@evil.com"]})
    assert r.status_code == 400 and "stranger@evil.com" in r.json()["error"]["message"]
    ok = w.post(f"/projects/{pid}/channels", {"kind": "email", "recipients": ["Bob@Example.com"]})
    assert ok.status_code == 201 and ok.json()["recipients"] == ["bob@example.com"]  # lower-cased


def test_updating_a_channel(w, net):
    pid = make_project(w)
    cid = add_channel(w, pid, "email", url="", recipients=["bob@example.com"])["id"]
    r = w.patch(f"/projects/{pid}/channels/{cid}", {"enabled": False, "min_severity": "critical", "recipients": ["carol@example.com", "stranger@evil.com"]})
    assert r.status_code == 200
    out = r.json()
    assert out["enabled"] is False and out["min_severity"] == "critical" and out["recipients"] == ["carol@example.com"]  # outsiders dropped
    assert w.patch(f"/projects/{pid}/channels/nope", {"enabled": True}).status_code == 404


def test_removing_a_channel_and_not_touching_other_projects(w, net):
    pid = make_project(w)
    other = w.post("/projects", {"name": "Other", "url": "https://other.example.com"}, who="bob").json()["id"]
    cid = add_channel(w, pid)["id"]
    assert w.delete(f"/projects/{other}/channels/{cid}", who="bob").status_code == 404  # another project's channel id
    assert w.patch(f"/projects/{other}/channels/{cid}", {"enabled": False}, who="bob").status_code == 404
    assert w.post(f"/projects/{other}/channels/{cid}/test", who="bob").status_code == 404
    assert w.delete(f"/projects/{pid}/channels/{cid}").status_code == 204
    assert w.get(f"/projects/{pid}/channels").json()["channels"] == []
    assert any("Removed notifications" in a["text"] for a in w.get(f"/projects/{pid}/activity").json()["activity"])


def test_only_admins_manage_channels(w, net):
    pid = make_project(w)
    cid = add_channel(w, pid)["id"]
    assert w.post(f"/projects/{pid}/channels", {"kind": "webhook", "url": "https://hooks.example.com/z"}, who="bob").status_code == 403
    assert w.patch(f"/projects/{pid}/channels/{cid}", {"enabled": False}, who="bob").status_code == 403
    assert w.post(f"/projects/{pid}/channels/{cid}/test", who="bob").status_code == 403
    assert w.get(f"/projects/{pid}/channels", who="bob").status_code == 200  # viewers may look


def test_channel_test_sends_one_message_and_reports_the_result(w, net):
    pid = make_project(w)
    cid = add_channel(w, pid, min_severity="critical")["id"]
    out = w.post(f"/projects/{pid}/channels/{cid}/test").json()
    assert len(net) == 1 and out["results"][0]["status"] == "sent"
    assert "Test notification for Store" in json.loads(net[0]["body"])["title"]
    net.plan["status"] = 500
    bad = w.post(f"/projects/{pid}/channels/{cid}/test").json()
    assert bad["results"][0]["status"] == "failed" and bad["results"][0]["detail"] == "HTTP 500"


def test_channel_test_works_even_when_the_channel_is_switched_off_and_during_quiet_hours(w, net):
    pid = make_project(w)
    cid = add_channel(w, pid)["id"]
    w.patch(f"/projects/{pid}/channels/{cid}", {"enabled": False})
    with w.sess() as s:
        p = s.get(MaintProject, pid)
        p.alerting = {"quiet_start": 0, "quiet_end": 24}
        s.add(p)
        s.commit()
    assert w.post(f"/projects/{pid}/channels/{cid}/test").json()["results"][0]["status"] == "sent"
    assert notices(w, channel="in_app") == []  # a test never creates in-app notices


# ── who gets what ───────────────────────────────────────────────────────────
def test_members_get_in_app_notices_and_approval_requests_go_to_admins_only(w, net):
    pid = make_project(w)
    proj = project_row(w, pid)
    notify.deliver(proj, None, "opened", "Down", "body", "warning")
    assert {n.recipient for n in notices(w, channel="in_app", event="opened")} == {"alice@example.com", "bob@example.com", "carol@example.com"}
    notify.deliver(proj, None, "awaiting_approval", "Approve?", "body", "warning", admins_only=True)
    assert {n.recipient for n in notices(w, channel="in_app", event="awaiting_approval")} == {"alice@example.com", "carol@example.com"}  # not the viewer


def test_channels_respect_their_minimum_severity(w, net):
    pid = make_project(w)
    add_channel(w, pid, min_severity="critical")
    proj = project_row(w, pid)
    notify.deliver(proj, None, "opened", "Minor", "b", "warning")
    assert net == []
    notify.deliver(proj, None, "opened", "Major", "b", "critical")
    assert len(net) == 1
    for event in ("resolved", "awaiting_approval", "report", "test"):  # these always go out
        notify.deliver(proj, None, event, event, "b", "info")
    assert len(net) == 5


def test_disabled_channels_send_nothing(w, net):
    pid = make_project(w)
    cid = add_channel(w, pid, min_severity="info")["id"]
    w.patch(f"/projects/{pid}/channels/{cid}", {"enabled": False})
    notify.deliver(project_row(w, pid), None, "opened", "t", "b", "critical")
    assert net == []


def test_quiet_hours_hold_back_everything_except_critical(w, net):
    pid = make_project(w)
    add_channel(w, pid, min_severity="info")
    with w.sess() as s:
        p = s.get(MaintProject, pid)
        p.alerting = {"quiet_start": 0, "quiet_end": 24}  # always quiet
        s.add(p)
        s.commit()
    proj = project_row(w, pid)
    notify.deliver(proj, None, "opened", "Warning", "b", "warning")
    assert net == []
    skipped = notices(w, channel="webhook")
    assert skipped and skipped[0].status == "skipped" and "Quiet hours" in skipped[0].detail
    assert notices(w, channel="in_app", event="opened")  # people still see it in the app
    notify.deliver(proj, None, "opened", "Critical", "b", "critical")
    assert len(net) == 1


def test_email_is_skipped_when_the_server_has_no_mail_settings_and_only_members_are_mailed(w, net, monkeypatch):
    monkeypatch.setenv("SMTP_HOST", "")
    pid = make_project(w)
    cid = add_channel(w, pid, "email", url="", recipients=["bob@example.com"], min_severity="info")["id"]
    with w.sess() as s:  # someone who is not a member sneaks into the list (e.g. removed later)
        ch = s.get(MaintChannel, cid)
        ch.recipients = ["bob@example.com", "outsider@evil.com"]
        s.add(ch)
        s.commit()
    notify.deliver(project_row(w, pid), None, "opened", "t", "b", "critical")
    mails = notices(w, channel="email")
    assert [m.recipient for m in mails] == ["bob@example.com"]
    assert mails[0].status == "skipped" and "isn't configured" in mails[0].detail


def test_email_sending_success_and_failure_are_recorded(monkeypatch):
    monkeypatch.setenv("SMTP_HOST", "smtp.test")
    monkeypatch.setenv("SMTP_USER", "u")
    import app.core.email as mail

    got = {}
    monkeypatch.setattr(mail, "send_email", lambda to, subject, body: got.update(to=to, subject=subject))
    assert notify._send_email("bob@example.com", "Down", "b") == ("sent", "")
    assert got == {"to": "bob@example.com", "subject": "[Maintenance IO] Down"}

    def broken(*a):
        raise ConnectionError("smtp down")

    monkeypatch.setattr(mail, "send_email", broken)
    st, why = notify._send_email("bob@example.com", "Down", "b")
    assert st == "failed" and "ConnectionError" in why


def test_one_broken_channel_does_not_stop_the_others(w, net):
    pid = make_project(w)
    add_channel(w, pid, "webhook", url="https://broken.example.com/x", label="broken", min_severity="info")
    add_channel(w, pid, "slack", url="https://hooks.slack.com/services/T/B/ok", label="slack", min_severity="info")
    net.plan["fail_hosts"].add("broken.example.com")
    sent = notify.deliver(project_row(w, pid), None, "opened", "t", "b", "critical")
    assert sent == 2
    assert [n.status for n in notices(w, channel="webhook")] == ["failed"] and "RuntimeError" in notices(w, channel="webhook")[0].detail
    assert [n.status for n in notices(w, channel="slack")] == ["sent"]
    assert json.loads(net[0]["body"])["text"].startswith("*t*")  # Slack text format


def test_teams_message_format(w, net):
    pid = make_project(w)
    add_channel(w, pid, "teams", url="https://acme.webhook.office.com/webhookb2/abc", min_severity="info")
    notify.deliver(project_row(w, pid), None, "opened", "Title", "line1\nline2", "critical")
    assert json.loads(net[0]["body"])["text"] == "**Title**\n\nline1\n\nline2"


def test_webhook_payload_describes_the_incident(w, net):
    pid = make_project(w)
    add_channel(w, pid, min_severity="info")
    inc = make_incident(w, pid, severity="critical")
    notify.deliver(project_row(w, pid), inc, "opened", "t", "b", "critical")
    p = json.loads(net[0]["body"])
    assert p["project"] == {"id": pid, "name": "Store"} and p["incident"]["id"] == inc.id and p["severity"] == "critical" and p["event"] == "opened"


# ── "once per event" ────────────────────────────────────────────────────────
def test_an_incident_event_is_announced_once(w, net):
    pid = make_project(w)
    inc = make_incident(w, pid, severity="critical")
    proj = project_row(w, pid)
    notify.incident(proj, inc, "opened")
    first = len(notices(w, channel="in_app"))
    assert first == 3
    notify.incident(proj, inc, "opened")
    assert len(notices(w, channel="in_app")) == first  # the second call changed nothing
    notify.incident(proj, inc, "resolved")
    assert len(notices(w, channel="in_app")) == first * 2


def test_reopened_repair_and_reminder_may_repeat_but_info_never_notifies(w, net):
    pid = make_project(w)
    proj = project_row(w, pid)
    inc = make_incident(w, pid, severity="critical")
    for kind in ("reopened", "reopened", "repair", "repair", "reminder", "reminder"):
        notify.incident(proj, inc, kind)
    assert len(notices(w, channel="in_app")) == 6 * 3
    quiet = make_incident(w, pid, severity="info")
    before = len(notices(w))
    notify.incident(proj, quiet, "opened")
    assert len(notices(w)) == before


def test_getting_worse_is_announced_once_per_severity(w, net):
    pid = make_project(w)
    proj = project_row(w, pid)
    inc = make_incident(w, pid, severity="warning")
    notify.incident(proj, inc, "escalated")
    notify.incident(proj, inc, "escalated")
    assert len(notices(w, event="escalated", channel="in_app")) == 3
    inc.severity = "critical"
    notify.incident(proj, inc, "escalated")
    assert len(notices(w, event="escalated", channel="in_app")) == 6


# ── reminders ───────────────────────────────────────────────────────────────
def _age(w, inc_id, minutes, notified=None):
    with w.sess() as s:
        row = s.get(MaintIncident, inc_id)
        row.first_seen = utcnow() - timedelta(minutes=minutes)
        if notified is not None:
            row.notified = notified
        s.add(row)
        s.commit()


def _set_alerting(w, pid, **al):
    with w.sess() as s:
        p = s.get(MaintProject, pid)
        p.alerting = al
        s.add(p)
        s.commit()


def test_reminders_for_old_unresolved_critical_incidents(w, net):
    pid = make_project(w)
    inc = make_incident(w, pid, severity="critical")
    _age(w, inc.id, 30)
    assert notify.escalate() == 0  # only 30 minutes old; the default wait is 60
    _age(w, inc.id, 120)
    assert notify.escalate() == 1
    assert [n.title for n in notices(w, event="reminder", channel="in_app")][0].startswith("Still unresolved")
    assert any("reminder 1 of 3" in n.body for n in notices(w, event="reminder"))
    assert notify.escalate() == 0  # just reminded; wait again


def test_reminders_stop_at_the_maximum_and_follow_project_settings(w, net):
    pid = make_project(w)
    _set_alerting(w, pid, escalate_after_min=10, max_reminders=2)
    inc = make_incident(w, pid, severity="critical")
    _age(w, inc.id, 600, notified={"reminders": 1, "last_reminder": (utcnow() - timedelta(minutes=11)).isoformat()})
    assert notify.escalate() == 1
    _age(w, inc.id, 600, notified={"reminders": 2, "last_reminder": (utcnow() - timedelta(minutes=500)).isoformat()})
    assert notify.escalate() == 0  # max reached


def test_zero_reminders_means_never(w, net):
    pid = make_project(w)
    _set_alerting(w, pid, max_reminders=0, escalate_after_min=1)
    inc = make_incident(w, pid, severity="critical")
    _age(w, inc.id, 600)
    assert notify.escalate() == 0


def test_no_reminders_for_warnings_or_resolved_incidents(w, net):
    pid = make_project(w)
    warn = make_incident(w, pid, severity="warning")
    done = make_incident(w, pid, severity="critical", status="resolved")
    _age(w, warn.id, 600)
    _age(w, done.id, 600)
    assert notify.escalate() == 0


# ── the in-app inbox ────────────────────────────────────────────────────────
def test_inbox_unread_count_and_marking_read(w, net):
    pid = make_project(w)
    proj = project_row(w, pid)
    notify.deliver(proj, None, "opened", "One", "b", "warning")
    notify.deliver(proj, None, "opened", "Two", "b", "warning")
    bob = w.get("/notifications", who="bob").json()
    assert bob["unread"] == 2 and [i["title"] for i in bob["items"]] == ["Two", "One"] and bob["items"][0]["project"] == "Store"
    assert w.get("/notifications", who="dave").json() == {"unread": 0, "items": []}  # not a member
    first_id = bob["items"][1]["id"]
    assert w.post("/notifications/read", {"ids": [first_id]}, who="bob").status_code == 200
    assert w.get("/notifications", who="bob").json()["unread"] == 1
    assert w.get("/notifications", who="carol").json()["unread"] == 2  # someone else's inbox is untouched
    w.post("/notifications/read", {}, who="bob")
    assert w.get("/notifications", who="bob").json()["unread"] == 0


def test_delivery_log_lists_external_sends_not_in_app(w, net):
    pid = make_project(w)
    add_channel(w, pid, min_severity="info")
    notify.deliver(project_row(w, pid), None, "opened", "t", "b", "critical")
    rows = w.get(f"/projects/{pid}/deliveries").json()["deliveries"]
    assert [r["channel"] for r in rows] == ["webhook"] and rows[0]["status"] == "sent"
