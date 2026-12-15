# tests/test_seo.py
#
# The SEO module of Maintenance IO:
#   TestEngine     the crawl and the checks (seo_audit.py) on a fake site — every
#                  rule, robots / sitemap, limits, evidence and Miso's diagnosis
#   TestSchedules  next-run maths: timezones, DST, weekly / monthly / custom
#   TestModule     end to end on sites deployed with Deployer.io (the Maintenance
#                  IO test world): manual audits, baselines, resolved issues and
#                  regressions, finding decisions and permissions, budgets,
#                  duplicate protection, schedules that survive restarts, missed
#                  runs, deploy triggers, notifications
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

import pytest
from sqlmodel import select

from app.maintenance import seo, seo_audit
from app.maintenance.models import MaintActivity, MaintNotice, MaintSeoAudit, MaintSeoFinding, MaintSeoSchedule, utcnow
from tests.test_maintenance import connected_shop, w  # noqa: F401 — the Maintenance IO test world

UTC = timezone.utc


# ── a fake site for the engine ───────────────────────────────────────────────
@dataclass
class Resp:
    url: str
    status: int | None = 200
    headers: dict = field(default_factory=lambda: {"content-type": "text/html"})
    body: bytes = b""
    ms: int = 40
    final_url: str = ""
    redirects: list = field(default_factory=list)
    error_kind: str | None = None
    error: str | None = None

    def text(self, limit: int = 10**9) -> str:
        return self.body[:limit].decode()


def page(title="Acme — handmade shoes", desc="Handmade leather shoes, made to order in Kanpur and shipped across India.", h1="Shoes",
         body="<p>" + "Our shoes are made by hand from vegetable-tanned leather. " * 5 + "</p>", head_extra="", links=(), lang="en"):
    head = (f"<title>{title}</title>" if title is not None else "") + (f'<meta name="description" content="{desc}">' if desc is not None else "")
    head += '<meta name="viewport" content="width=device-width, initial-scale=1"><meta property="og:title" content="x"><meta property="og:description" content="x">'
    head += '<meta property="og:image" content="https://acme.test/og.png"><meta name="twitter:card" content="summary"><script type="application/ld+json">{"@type":"Organization"}</script>'
    a = "".join(f'<a href="{x}">{x}</a>' for x in links)
    return f'<!doctype html><html{f" lang={lang}" if lang else ""}><head>{head}{head_extra}</head><body>{f"<h1>{h1}</h1>" if h1 else ""}{body}{a}</body></html>'.encode()


class Site:
    def __init__(self, pages: dict, robots: str | None = "User-agent: *\nAllow: /\nSitemap: https://acme.test/sitemap.xml", sitemap: list | None = None, https_redirect=True):
        self.pages, self.robots, self.sitemap, self.https_redirect = pages, robots, sitemap, https_redirect
        self.calls = []

    def __call__(self, url, timeout=10.0, max_bytes=10**9):
        self.calls.append(url)
        if url.startswith("http://"):
            return Resp(url, 301 if self.https_redirect else 200, body=b"", redirects=[{"status": 301, "to": url.replace("http://", "https://")}] if self.https_redirect else [])
        path = url.split("acme.test", 1)[1] or "/"
        if path == "/robots.txt":
            return Resp(url, 200, {"content-type": "text/plain"}, self.robots.encode()) if self.robots is not None else Resp(url, 404, body=b"nope")
        if path == "/sitemap.xml":
            if self.sitemap is None:
                return Resp(url, 404, body=b"")
            locs = "".join(f"<url><loc>https://acme.test{p}</loc></url>" for p in self.sitemap)
            return Resp(url, 200, {"content-type": "application/xml"}, f'<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{locs}</urlset>'.encode())
        p = self.pages.get(path)
        if p is None:
            return Resp(url, 404, body=b"<h1>Not found</h1>", final_url=url)
        if isinstance(p, Resp):
            p.url, p.final_url = url, p.final_url or url
            return p
        return Resp(url, 200, body=p, final_url=url)


CFG = {"start_path": "/", "max_pages": 25, "max_depth": 3, "timeout_s": 60, "respect_robots": True}


def rules(result) -> dict:
    out = {}
    for f in result["findings"]:
        out.setdefault(f["rule"], []).append(f)
    return out


class TestEngine:
    def test_a_clean_site_has_no_warnings(self):
        site = Site({"/": page(links=["/about"], head_extra='<link rel="canonical" href="https://acme.test/">'),
                     "/about": page(title="About Acme — our workshop", desc="Meet the people who make Acme shoes by hand in our Kanpur workshop, since 1987.", h1="About",
                                    head_extra='<link rel="canonical" href="https://acme.test/about">')}, sitemap=["/", "/about"])
        r = seo_audit.run("https://acme.test/", CFG, site)
        assert [p["url"] for p in r["pages"]] == ["https://acme.test/", "https://acme.test/about"]
        assert not [f for f in r["findings"] if f["severity"] != "info"], r["findings"]
        assert r["site"]["sitemap"] == {"url": "https://acme.test/sitemap.xml", "urls": 2} and r["site"]["robots"]["present"]
        assert seo_audit.health(r["findings"]) == 100 and r["site"]["unavailable"]

    def test_every_page_rule_with_evidence_and_diagnosis(self):
        bad = page(title=None, desc=None, h1=None, lang=None, body='<h2>a</h2><h4>b</h4><img src="/a.png"><img src="/b.png" alt="b"><img src="http://cdn.test/c.png" alt="">',
                   head_extra='<meta name="robots" content="noindex"><link rel="canonical" href="https://other.test/"><script type="application/ld+json">{bad json</script>',
                   links=["/gone", "/dup1", "/dup2", "/js"]).replace(b'<meta name="viewport" content="width=device-width, initial-scale=1">', b"")
        site = Site({"/": page(links=["/bad"]), "/bad": bad,
                     "/dup1": page(title="Same", desc="Same description that is long enough to pass the length check here."),
                     "/dup2": page(title="Same", desc="Same description that is long enough to pass the length check here."),
                     "/js": b'<!doctype html><html lang="en"><head><title>App shell page here</title></head><body><div id="root"></div><script src="/app.js"></script></body></html>',
                     "/slow": Resp("", 200, body=page(), ms=3500)}, sitemap=["/", "/bad", "/slow"])
        r = rules(seo_audit.run("https://acme.test/", CFG, site))
        for rule in ("meta.title_missing", "meta.description_missing", "headings.h1_missing", "headings.skipped_level", "lang.missing", "mobile.viewport_missing",
                     "index.noindex", "index.noindex_in_sitemap", "canonical.other_host", "schema.invalid", "images.alt_missing", "security.mixed_content",
                     "links.broken", "http.error", "meta.title_duplicate", "meta.description_duplicate", "meta.title_length", "render.client_side", "perf.slow"):
            assert rule in r, rule
        assert r["images.alt_missing"][0]["evidence"]["images"] == ["/a.png"]  # alt="" counts as present (decorative)
        assert r["links.broken"][0]["evidence"]["targets"] == [{"url": "https://acme.test/gone", "status": 404}]
        assert r["http.error"][0]["evidence"]["linked_from"] == ["https://acme.test/bad"]
        groups = [sorted(f["evidence"]["urls"]) for f in r["meta.title_duplicate"]]
        assert ["https://acme.test/dup1", "https://acme.test/dup2"] in groups and ["https://acme.test/", "https://acme.test/slow"] in groups
        assert r["render.client_side"][0]["how"] == "inferred" and r["index.noindex"][0]["how"] == "confirmed"
        assert r["perf.slow"][0]["severity"] == "warning" and r["perf.slow"][0]["evidence"]["ms"] == 3500
        d = r["index.noindex"][0]["diagnosis"]
        assert d["agent"] == "miso" and d["fix"] and d["impact"] and d["confidence"] in ("high", "medium", "low")

    def test_site_level_rules(self):
        r = rules(seo_audit.run("https://acme.test/", CFG, Site({"/": page()}, robots=None, sitemap=None, https_redirect=False)))
        assert {"robots.missing", "sitemap.missing", "https.no_redirect", "schema.none"} - {"schema.none"} <= set(r)
        r = rules(seo_audit.run("https://acme.test/", CFG, Site({"/": page()}, robots="User-agent: *\nDisallow: /", sitemap=["/"])))
        assert r["robots.blocks_all"][0]["severity"] == "critical" and "robots.no_sitemap" in r
        r = rules(seo_audit.run("http://acme.test/", CFG, Site({"/": page()}, sitemap=["/"])))
        assert "https.missing" in r

    def test_noindex_on_the_home_page_is_critical(self):
        r = rules(seo_audit.run("https://acme.test/", CFG, Site({"/": page(head_extra='<meta name="robots" content="noindex, nofollow">')}, sitemap=["/"])))
        assert r["index.noindex"][0]["severity"] == "critical"

    def test_limits_scope_and_robots_are_enforced(self):
        links = [f"/p{i}" for i in range(40)] + ["/admin/x", "/blog/a"]
        pages = {"/": page(links=links), **{f"/p{i}": page(title=f"Page {i} of the Acme catalogue", links=[f"/deep{i}"]) for i in range(40)},
                 "/admin/x": page(), "/blog/a": page(), **{f"/deep{i}": page() for i in range(40)}}
        site = Site(pages, robots="User-agent: *\nDisallow: /admin\nSitemap: https://acme.test/sitemap.xml", sitemap=["/"])
        r = seo_audit.run("https://acme.test/", {**CFG, "max_pages": 10, "max_depth": 1, "exclude_paths": ["/blog"]}, site)
        urls = [p["url"] for p in r["pages"]]
        assert len(urls) == 10 and r["site"]["stopped"] == "page limit (10)"
        assert not any("/deep" in u or "/admin" in u or "/blog" in u for u in urls)
        assert len([c for c in site.calls if "/p" in c or c.endswith("acme.test/")]) <= 11  # never fetched beyond the limit
        r = seo_audit.run("https://acme.test/", {**CFG, "max_pages": 100, "max_depth": 1}, Site(pages, robots="User-agent: *\nDisallow: /admin", sitemap=["/"]))
        assert "https://acme.test/admin/x" in r["site"]["blocked_by_robots"]

    def test_the_deadline_stops_the_crawl(self):
        clock = iter(range(0, 10000, 7))
        r = seo_audit.run("https://acme.test/", {**CFG, "timeout_s": 20}, Site({"/": page(links=[f"/p{i}" for i in range(20)]), **{f"/p{i}": page() for i in range(20)}}, sitemap=["/"]),
                          now=lambda: next(clock))
        assert r["site"]["stopped"] == "time limit" and len(r["pages"]) < 20

    def test_robots_parsing(self):
        rb = seo_audit.parse_robots("User-agent: *\nDisallow: /private\nAllow: /private/ok\n\nUser-agent: other\nDisallow: /\nSitemap: https://a/s.xml")
        assert not rb["blocks_all"] and rb["sitemaps"] == ["https://a/s.xml"]
        assert not seo_audit.robots_allows(rb["rules"], "/private/x") and seo_audit.robots_allows(rb["rules"], "/private/ok/1")
        assert seo_audit.robots_allows(rb["rules"], "/public")


# ── schedule maths ───────────────────────────────────────────────────────────
def sch(**kw):
    return MaintSeoSchedule(project_id="p", **{"frequency": "daily", "time_of_day": "03:00", "timezone": "UTC", **kw})


class TestSchedules:
    def test_daily_in_a_timezone(self):
        # 03:00 in Kolkata is 21:30 UTC the day before
        assert seo.next_slot(sch(timezone="Asia/Kolkata"), datetime(2026, 10, 18, 12, 0, tzinfo=UTC)) == datetime(2026, 10, 18, 21, 30, tzinfo=UTC)

    def test_weekly_monthly_custom(self):
        after = datetime(2026, 10, 18, 12, 0, tzinfo=UTC)  # a Sunday
        assert seo.next_slot(sch(frequency="weekly", weekday=0), after) == datetime(2026, 10, 19, 3, 0, tzinfo=UTC)
        assert seo.next_slot(sch(frequency="monthly", day_of_month=1), after) == datetime(2026, 11, 1, 3, 0, tzinfo=UTC)
        assert seo.next_slot(sch(frequency="custom", interval_hours=12, last_run_at=after), after) == after + timedelta(hours=12)

    def test_dst(self):
        ny = sch(timezone="America/New_York", time_of_day="02:30")
        # 8 Mar 2026: 02:30 doesn't exist in New York → 03:30 EDT (07:30 UTC)
        assert seo.next_slot(ny, datetime(2026, 3, 8, 0, 0, tzinfo=UTC)) == datetime(2026, 3, 8, 7, 30, tzinfo=UTC)
        # either side of the change the wall-clock time holds
        assert seo.next_slot(ny, datetime(2026, 3, 1, 0, 0, tzinfo=UTC)) == datetime(2026, 3, 1, 7, 30, tzinfo=UTC)
        assert seo.next_slot(ny, datetime(2026, 3, 10, 0, 0, tzinfo=UTC)) == datetime(2026, 3, 10, 6, 30, tzinfo=UTC)

    def test_bad_input_is_refused(self):
        for bad in ({"timezone": "Mars/Base"}, {"time_of_day": "25:00"}, {"day_of_month": 31}, {"interval_hours": 1}, {"frequency": "hourly"}):
            with pytest.raises(seo.MaintError):
                seo._validate_schedule(sch(), bad)


# ── end to end on Deployer.io sites ──────────────────────────────────────────
GOOD = {
    "index.html": '<!doctype html><html lang="en"><head><title>Acme shoes — handmade in Kanpur</title><meta name="description" content="Handmade leather shoes from our Kanpur workshop, made to order and shipped across India."><meta name="viewport" content="width=device-width"></head>'
                  '<body><h1>Acme shoes</h1><p>Our shoes are made by hand from vegetable-tanned leather.</p><a href="/about.html">About</a></body></html>',
    "about.html": '<!doctype html><html lang="en"><head><title>About the Acme workshop</title><meta name="description" content="Meet the people who make Acme shoes by hand in our Kanpur workshop since 1987."><meta name="viewport" content="width=device-width"></head>'
                  '<body><h1>About us</h1><p>We have made shoes by hand since 1987.</p><a href="/">Home</a></body></html>',
    "robots.txt": "User-agent: *\nAllow: /\n",
}


def run_audit(w, pid, who="alice"):
    r = w.post(f"/projects/{pid}/seo/audits", who=who)
    assert r.status_code == 202, r.text
    return w.get(f"/projects/{pid}/seo/audits/{r.json()['id']}").json()


def findings(w, pid, **params):
    return w.get(f"/projects/{pid}/seo/findings", params=params).json()["findings"]


class TestModule:
    def test_manual_audit_baseline_resolve_and_regression(self, w):
        broken = {**GOOD, "about.html": GOOD["about.html"].replace("<title>About the Acme workshop</title>", "").replace("<h1>About us</h1>", "")}
        pid = connected_shop(w, broken)["id"]
        a1 = run_audit(w, pid)
        assert a1["status"] == "succeeded" and a1["trigger"] == "manual" and a1["pages_crawled"] == 2 and a1["baseline_id"] is None
        assert a1["cost"]["ai_credits"] == 0 and a1["summary"]["unavailable"]
        open1 = {f["rule"]: f for f in findings(w, pid, status="open")}
        assert {"meta.title_missing", "headings.h1_missing", "sitemap.missing"} <= set(open1)
        assert open1["meta.title_missing"]["url"].endswith("/about.html") and open1["meta.title_missing"]["diagnosis"]["fix"]
        pages = {p["url"].rsplit("/", 1)[-1]: p for p in a1["pages"]}
        assert pages["about.html"]["data"]["title"] == "" and pages[""]["data"]["h1"] == ["Acme shoes"]

        w.deploy(GOOD)  # fixed
        a2 = run_audit(w, pid)
        assert a2["baseline_id"] == a1["id"] and a2["diff"]["resolved"] >= 2 and a2["diff"]["health_delta"] > 0
        resolved = {f["rule"] for f in findings(w, pid, status="resolved")}
        assert {"meta.title_missing", "headings.h1_missing"} <= resolved

        w.deploy(broken)  # the problem comes back
        a3 = run_audit(w, pid)
        assert a3["diff"]["regressed"] >= 2 and {x["title"] for x in a3["diff"]["regressions"]} >= {"Missing <title>"}
        back = next(f for f in findings(w, pid, status="open") if f["rule"] == "meta.title_missing")
        assert back["regressions"] == 1 and [h["to"] for h in back["history"]] == ["open", "resolved", "open"]
        with w.sess() as s:  # regressions are announced (in-app at least)
            assert s.exec(select(MaintNotice).where(MaintNotice.project_id == pid, MaintNotice.event == "seo")).first()
            assert s.exec(select(MaintActivity).where(MaintActivity.project_id == pid, MaintActivity.kind == "seo")).first()
        ov = w.get(f"/projects/{pid}/seo").json()
        assert ov["health"] == a3["health"] and ov["pages_analyzed"] == 2 and len(ov["trend"]) == 3 and ov["can"]["manage_components"]

    def test_decisions_and_permissions(self, w):
        pid = connected_shop(w, {**GOOD, "about.html": GOOD["about.html"].replace("<h1>About us</h1>", "")})["id"]
        w.post(f"/projects/{pid}/members", {"email": "bob@example.com", "role": "viewer"})
        assert w.post(f"/projects/{pid}/seo/audits", who="bob").status_code == 403  # viewers can look, not run
        run_audit(w, pid)
        f = next(x for x in findings(w, pid) if x["rule"] == "headings.h1_missing")
        assert w.patch(f"/projects/{pid}/seo/findings/{f['id']}", {"action": "dismiss"}, who="bob").status_code == 403
        assert w.get(f"/projects/{pid}/seo/findings", who="carol").status_code == 404  # not a member
        until = (datetime.now(UTC) + timedelta(days=7)).isoformat()
        r = w.patch(f"/projects/{pid}/seo/findings/{f['id']}", {"action": "defer", "until": until, "note": "after the launch"}).json()
        assert r["status"] == "deferred" and r["history"][-1]["by"] == "alice@example.com"
        assert w.patch(f"/projects/{pid}/seo/findings/{f['id']}", {"action": "defer", "until": "2020-01-01T00:00:00Z"}).status_code == 400
        run_audit(w, pid)  # still present, still deferred
        assert next(x for x in findings(w, pid) if x["id"] == f["id"])["status"] == "deferred"
        assert w.patch(f"/projects/{pid}/seo/findings/{f['id']}", {"action": "dismiss"}).json()["status"] == "dismissed"
        assert w.patch(f"/projects/{pid}/seo/findings/{f['id']}", {"action": "reopen"}).json()["status"] == "open"

    def test_limits_budgets_and_duplicates(self, w):
        pid = connected_shop(w, GOOD)["id"]
        w.post(f"/projects/{pid}/members", {"email": "dave@example.com", "role": "developer"})
        assert w.c.put(f"/api/v1/app/maintenance/projects/{pid}/seo/config", json={"max_pages": 5000}, headers=w.auth()).status_code == 400
        assert w.c.put(f"/api/v1/app/maintenance/projects/{pid}/seo/config", json={"budget": {"audits_per_day": 2}}, headers=w.auth("dave")).status_code == 403
        assert w.c.put(f"/api/v1/app/maintenance/projects/{pid}/seo/config", json={"max_pages": 1}, headers=w.auth("dave")).json()["max_pages"] == 1
        cfg = w.c.put(f"/api/v1/app/maintenance/projects/{pid}/seo/config", json={"budget": {"audits_per_day": 2}}, headers=w.auth()).json()
        assert cfg["budget"]["audits_per_day"] == 2
        a = run_audit(w, pid)
        assert a["pages_crawled"] == 1 and a["max_pages"] == 1  # the page limit holds
        # the same idempotency key never starts a second audit
        h = {**w.auth(), "Idempotency-Key": "abc"}
        one = w.c.post(f"/api/v1/app/maintenance/projects/{pid}/seo/audits", headers=h).json()
        two = w.c.post(f"/api/v1/app/maintenance/projects/{pid}/seo/audits", headers=h).json()
        assert one["id"] == two["id"]
        r = w.post(f"/projects/{pid}/seo/audits")  # third in 24 h → over budget, refused and recorded
        assert r.status_code == 429 and "Daily limit" in r.json()["error"]["message"]
        with w.sess() as s:
            assert s.exec(select(MaintSeoAudit).where(MaintSeoAudit.project_id == pid, MaintSeoAudit.status == "skipped")).first()

    def test_one_running_audit_per_project(self, w):
        pid = connected_shop(w, GOOD)["id"]
        with w.sess() as s:
            s.add(MaintSeoAudit(project_id=pid, idempotency_key="x", status="running", lease_until=utcnow() + timedelta(minutes=5)))
            s.commit()
        assert w.post(f"/projects/{pid}/seo/audits").json()["error"]["code"] == "AUDIT_RUNNING"

    def test_schedules_due_missed_and_restart_safe(self, w):
        pid = connected_shop(w, GOOD)["id"]
        r = w.post(f"/projects/{pid}/seo/schedules", {"frequency": "daily", "time_of_day": "03:00", "timezone": "Asia/Kolkata", "window_minutes": 60})
        assert r.status_code == 201, r.text
        sc = r.json()
        assert len(sc["upcoming"]) == 3 and sc["next_run_at"]
        assert w.post(f"/projects/{pid}/seo/schedules", {"timezone": "Nowhere/Land"}).status_code == 400
        assert seo.tick("t1") == 0  # nothing is due → nothing runs
        slot = datetime.fromisoformat(sc["next_run_at"].replace("Z", "+00:00"))
        # on time: one audit; a second worker in the same slot can't double it
        assert seo.tick("t1", now=slot + timedelta(minutes=1)) == 1
        assert seo.tick("t2", now=slot + timedelta(minutes=2)) == 0
        with w.sess() as s:
            audits = s.exec(select(MaintSeoAudit).where(MaintSeoAudit.project_id == pid, MaintSeoAudit.trigger == "schedule")).all()
            row = s.get(MaintSeoSchedule, sc["id"])
        assert len(audits) == 1 and audits[0].status == "succeeded" and audits[0].idempotency_key.endswith(sc["next_run_at"])
        nxt = row.next_run_at.replace(tzinfo=UTC)
        assert nxt == slot + timedelta(days=1) and row.last_status == "succeeded"  # stored in the database: survives a restart
        # the server was down for three days with catch-up off → one skip with a reason, not three runs
        w.patch(f"/projects/{pid}/seo/schedules/{sc['id']}", {"catch_up": False})
        with w.sess() as s:
            row = s.get(MaintSeoSchedule, sc["id"])
            row.next_run_at = nxt.replace(tzinfo=None)
            s.add(row)
            s.commit()
        seo.tick("t1", now=nxt + timedelta(days=3))
        with w.sess() as s:
            skipped = s.exec(select(MaintSeoAudit).where(MaintSeoAudit.project_id == pid, MaintSeoAudit.status == "skipped")).all()
            row = s.get(MaintSeoSchedule, sc["id"])
        assert len(skipped) == 1 and "Missed" in skipped[0].detail and row.last_status == "skipped"
        assert row.next_run_at.replace(tzinfo=UTC) > nxt + timedelta(days=3)
        # changing the timezone recomputes the next run
        moved = w.patch(f"/projects/{pid}/seo/schedules/{sc['id']}", {"timezone": "Europe/London"}).json()
        assert moved["next_run_at"].endswith(("03:00:00Z", "02:00:00Z", "03:00:00+00:00", "02:00:00+00:00"))

    def test_a_missed_run_catches_up_once(self, w):
        pid = connected_shop(w, GOOD)["id"]
        sc = w.post(f"/projects/{pid}/seo/schedules", {"frequency": "weekly", "weekday": 2, "time_of_day": "09:15", "timezone": "UTC", "window_minutes": 30}).json()
        slot = datetime.fromisoformat(sc["next_run_at"].replace("Z", "+00:00"))
        assert seo.tick("t1", now=slot + timedelta(hours=5)) == 1
        with w.sess() as s:
            a = s.exec(select(MaintSeoAudit).where(MaintSeoAudit.project_id == pid)).one()
        assert a.status == "succeeded"
        assert seo.tick("t1", now=slot + timedelta(hours=6)) == 0  # not again

    def test_deploy_trigger(self, w):
        pid = connected_shop(w, GOOD)["id"]
        w.c.put(f"/api/v1/app/maintenance/projects/{pid}/seo/config", json={"rules": {"on_deploy": True}}, headers=w.auth())
        seo.tick("t1")  # the release that was already live isn't "new"
        with w.sess() as s:
            assert not s.exec(select(MaintSeoAudit).where(MaintSeoAudit.project_id == pid)).all()
        w.deploy({**GOOD, "about.html": GOOD["about.html"].replace("<h1>About us</h1>", "")})
        seo.tick("t1")
        seo.tick("t1")  # the same release never audits twice
        with w.sess() as s:
            audits = s.exec(select(MaintSeoAudit).where(MaintSeoAudit.project_id == pid)).all()
            f = s.exec(select(MaintSeoFinding).where(MaintSeoFinding.project_id == pid, MaintSeoFinding.rule == "headings.h1_missing")).first()
        assert len(audits) == 1 and audits[0].trigger == "deployment" and audits[0].status == "succeeded" and f


# ── SEO fixes: Miso → approval → Bolt → verification ──────────────────────────
import json  # noqa: E402

from app.maintenance import bolt as bolt_agent  # noqa: E402
from app.maintenance import crew_tools  # noqa: E402

ABOUT_FIXED = GOOD["about.html"]


class SeoModel:
    """Scripted Bolt model: the approach, then the fixed page."""

    def __init__(self, files):
        self.files, self.prompts = files, []

    def __call__(self, messages, max_tokens=0):
        prompt = messages[-1]["content"]
        self.prompts.append(prompt)
        if "Propose how to fix it" in prompt:
            return json.dumps({"summary": "Add the missing title to the about page", "steps": ["Add a <title> to about.html"], "files": list(self.files), "risks": []})
        return json.dumps({"summary": "Added the title", "files": [{"path": p, "content": c} for p, c in self.files.items()]})


class TestSeoToBolt:
    def test_finding_to_verified_fix(self, w, monkeypatch):
        broken = {**GOOD, "about.html": GOOD["about.html"].replace("<title>About the Acme workshop</title>", "")}
        pid = connected_shop(w, broken)["id"]
        w.post(f"/projects/{pid}/members", {"email": "bob@example.com", "role": "developer"})
        w.post(f"/projects/{pid}/members", {"email": "carol@example.com", "role": "viewer"})
        run_audit(w, pid)
        f = next(x for x in findings(w, pid) if x["rule"] == "meta.title_missing")
        assert f["risk"] == "medium" and not f["bolt_task_id"]
        monkeypatch.setattr(bolt_agent, "_llm", SeoModel({"about.html": ABOUT_FIXED}))
        assert w.post(f"/projects/{pid}/seo/findings/{f['id']}/send-to-bolt", who="carol").status_code == 403  # viewers can't
        t = w.post(f"/projects/{pid}/seo/findings/{f['id']}/send-to-bolt", who="bob").json()
        h = t["handoff"]
        assert h["kind"] == "seo" and h["seo"]["rule"] == "meta.title_missing" and h["seo"]["path"] == "/about.html" and h["success_criteria"]
        assert t["status"] == "APPROACH_PROPOSED" and t["review"]["decision"] == "accept" and t["review"]["reproduced"][0]["reproduced"]
        assert t["messages"][0]["agent"] == "miso" and "don't change the site" in t["messages"][0]["text"]
        again = w.post(f"/projects/{pid}/seo/findings/{f['id']}/send-to-bolt", who="bob").json()
        assert again["id"] == t["id"]  # no duplicate task
        assert next(x for x in findings(w, pid) if x["id"] == f["id"])["bolt_task_id"] == t["id"]
        t = w.post(f"/projects/{pid}/tasks/{t['id']}/approve-approach", who="bob").json()
        assert t["status"] == "AWAITING_APPROVAL", t.get("failure_reason")
        gate = {c["key"]: c for c in t["quality_gate"]["checks"]}
        assert gate["seo_rule"]["status"] == "passed" and "no longer reported" in gate["seo_rule"]["detail"]  # the rule re-run on the preview
        assert w.post(f"/projects/{pid}/tasks/{t['id']}/publish", who="bob").status_code == 403  # admins publish
        t = w.post(f"/projects/{pid}/tasks/{t['id']}/publish").json()
        assert t["status"] == "COMPLETE" and t["health_gate"]["status"] == "recovered"
        done = next(x for x in findings(w, pid, status="resolved") if x["id"] == f["id"])
        assert "Verified on the live site" in done["history"][-1]["why"] and done["history"][-1]["by"] == "miso"
        assert any(m["agent"] == "miso" and "ranking" in m["text"] for m in w.get(f"/projects/{pid}/tasks/{t['id']}").json()["messages"])

    def test_high_risk_needs_an_admin_and_gone_issues_are_rejected(self, w, monkeypatch):
        site = {**GOOD, "about.html": GOOD["about.html"].replace("<head>", '<head><meta name="robots" content="noindex">')}
        pid = connected_shop(w, site)["id"]
        # Two Bolt jobs are open at once and each holds max(350, estimate) credits,
        # so the owner needs more than the 500 trial credits.
        from app.ace import wallet
        from app.billing import service as billing

        owner = w.users["alice"]["uid"]
        billing.account(owner)
        wallet.run(lambda s: wallet.grant(s, owner, 2000, idempotency_key=f"test-seo:{owner}", source="test"))
        w.post(f"/projects/{pid}/members", {"email": "bob@example.com", "role": "developer"})
        run_audit(w, pid)
        f = next(x for x in findings(w, pid) if x["rule"] == "index.noindex")
        assert f["risk"] == "high"
        monkeypatch.setattr(bolt_agent, "_llm", SeoModel({"about.html": GOOD["about.html"]}))
        assert w.post(f"/projects/{pid}/seo/findings/{f['id']}/send-to-bolt", who="bob").status_code == 403  # indexing changes: admins only
        t = w.post(f"/projects/{pid}/seo/findings/{f['id']}/send-to-bolt").json()
        assert t["status"] == "APPROACH_PROPOSED" and t["handoff"]["seo"]["risk"] == "high"
        assert w.post(f"/projects/{pid}/tasks/{t['id']}/approve-approach", who="bob").status_code == 403  # …and its approach too
        # an issue that's already gone on the live site isn't "fixed" again: the site is fixed by
        # hand, the finding is still open (no audit since), and it's sent again (a new handoff)
        w.deploy(GOOD)
        with w.sess() as s:
            from app.maintenance.models import MaintSeoFinding as F

            row = s.get(F, f["id"])
            row.last_seen = utcnow()  # a new sighting → a new handoff, not the open task
            s.add(row)
            s.commit()
        t2 = w.post(f"/projects/{pid}/seo/findings/{f['id']}/send-to-bolt").json()
        assert t2["id"] != t["id"] and t2["status"] == "BLOCKED" and t2["review"]["decision"] == "reject" and "no longer shows up" in t2["review"]["summary"]

    def test_both_agents_may_check_seo_but_only_read(self):
        perms = crew_tools.permissions()
        for agent in ("miso", "bolt"):
            tool = next(x for x in perms[agent]["tools"] if x["name"] == "seo_check")
            assert tool["mutates"] is False
