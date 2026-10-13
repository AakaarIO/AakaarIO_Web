# app/maintenance/extra_components.py
#
# More monitoring components, each fully configurable per project:
#
#   heartbeat       cron jobs / workers ping a URL; alert when pings stop
#                   (or when the job reports a failure with ?status=fail)
#   content         page content changed beyond a similarity threshold
#                   (defacement, a CMS accident) — "Accept change" re-baselines
#   dns             expected DNS records (A / AAAA / CNAME / MX / TXT / NS)
#   port            a TCP port answers (public hosts only — same rules as HTTP)
#   domain_expiry   the domain's registration expiry, from RDAP (the registries'
#                   public lookup protocol)
#
# Registered into components.REGISTRY on import. heartbeat and content need
# stored state, so the scheduler evaluates them (evaluate_heartbeat /
# evaluate_content below).

from __future__ import annotations

import difflib
import hashlib
import json
import re
import socket
import time
from datetime import datetime, timedelta
from typing import Optional
from urllib.parse import urlsplit

from sqlmodel import select

from app.maintenance import components as reg
from app.maintenance import netguard
from app.maintenance.components import F, Outcome, finding
from app.maintenance.models import MaintSignal, iso, utcnow

DNS_TYPES = ("A", "AAAA", "CNAME", "MX", "TXT", "NS")


def _aware(dt):
    return dt.replace(tzinfo=utcnow().tzinfo) if dt is not None and dt.tzinfo is None else dt


def _host(project) -> str:
    return (urlsplit(project.url).hostname or "").lower()


def registrable(host: str) -> str:
    from app.sitehost.domains import TWO_PART_SUFFIXES

    labels = host.strip(".").split(".")
    if len(labels) >= 3 and ".".join(labels[-2:]) in TWO_PART_SUFFIXES:
        return ".".join(labels[-3:])
    return ".".join(labels[-2:])


# ── DNS records ──────────────────────────────────────────────────────────────
def parse_dns_rules(lines: list) -> list[dict]:
    rules = []
    for line in lines:
        parts = line.split()
        if len(parts) < 2 or parts[0].upper() not in DNS_TYPES:
            raise reg.ConfigError(f"“{line}” — use: TYPE name [expected value], e.g. A example.com 93.184.216.34 (types: {', '.join(DNS_TYPES)}).")
        name = parts[1].lower().strip(".")
        if not re.fullmatch(r"[a-z0-9_.-]{1,253}", name):
            raise reg.ConfigError(f"“{parts[1]}” isn't a valid DNS name.")
        rules.append({"type": parts[0].upper(), "name": name, "expected": " ".join(parts[2:]).strip().lower().rstrip(".")})
    return rules


def check_dns(project, comp, cfg, secrets) -> Outcome:
    from app.sitehost import domains as dns

    rules = parse_dns_rules(cfg.get("records") or [])
    findings, ev = [], []
    for r in rules:
        key = f"dns:{r['type']}:{r['name']}"
        try:
            got = [g.lower().rstrip(".") for g in dns.lookup(r["name"], r["type"])]
        except dns.DnsUnavailable:
            findings.append(finding(f"{key}:timeout", "availability", "warning", f"DNS lookup for {r['name']} timed out", "The resolver didn't answer in time.", r["name"]))
            ev.append({**r, "answers": None})
            continue
        ev.append({**r, "answers": got})
        critical = r["type"] in ("A", "AAAA", "CNAME")
        if not got:
            findings.append(finding(f"{key}:missing", "availability", "critical" if critical else "warning", f"{r['type']} record for {r['name']} is missing", "The name has no record of this type.", r["name"]))
        elif r["expected"] and not any(r["expected"] == g or (r["type"] in ("TXT", "MX") and r["expected"] in g) for g in got):
            findings.append(finding(f"{key}:mismatch", "availability", "critical" if critical else "warning", f"{r['type']} {r['name']} changed", f"Expected {r['expected']}; found {', '.join(got[:5])}.", r["name"]))
    return Outcome(not findings, f"{len(rules) - len({f['affected'] for f in findings})} of {len(rules)} records as expected", None, None, {"records": ev}, findings)


# ── TCP ports ────────────────────────────────────────────────────────────────
def parse_targets(lines: list) -> list[tuple[str, int]]:
    out = []
    for line in lines:
        host, _, port = line.strip().rpartition(":")
        if not host or not port.isdigit() or not 1 <= int(port) <= 65535:
            raise reg.ConfigError(f"“{line}” — use host:port, e.g. mail.example.com:587.")
        out.append((host.strip("[]").lower(), int(port)))
    return out


def check_port(project, comp, cfg, secrets) -> Outcome:
    findings, ev = [], []
    timeout = cfg.get("timeout_s", 5)
    for host, port in parse_targets(cfg.get("targets") or []):
        target = f"{host}:{port}"
        started = time.perf_counter()
        try:
            addrs = netguard.resolve_public(host)
            with socket.create_connection((addrs[0], port), timeout=timeout):
                pass
            ms = int((time.perf_counter() - started) * 1000)
            ev.append({"target": target, "ok": True, "ms": ms})
        except netguard.Blocked as e:
            ev.append({"target": target, "ok": False, "error": str(e)})
            findings.append(finding(f"port:{target}:blocked", "availability", "warning", f"{target} can't be checked (non-public address)", str(e), target))
        except LookupError as e:
            ev.append({"target": target, "ok": False, "error": str(e)})
            findings.append(finding(f"port:{target}:down", "availability", "critical", f"{target}: host doesn't resolve", str(e), target))
        except (OSError, socket.timeout) as e:
            ev.append({"target": target, "ok": False, "error": str(e)[:200]})
            why = "timed out" if isinstance(e, socket.timeout) or "timed out" in str(e) else "refused the connection"
            findings.append(finding(f"port:{target}:down", "availability", "critical", f"{target} {why}", str(e)[:200], target))
    lat = [e["ms"] for e in ev if e.get("ok")]
    return Outcome(not findings, f"{len(lat)} of {len(ev)} ports open" + (f" · {int(sum(lat) / len(lat))} ms" if lat else ""), None, int(sum(lat) / len(lat)) if lat else None, {"ports": ev}, findings)


# ── domain registration expiry (RDAP) ───────────────────────────────────────
def check_domain_expiry(project, comp, cfg, secrets) -> Outcome:
    domain = (cfg.get("domain") or registrable(_host(project))).strip().lower().strip(".")
    if not re.fullmatch(r"[a-z0-9-]+(\.[a-z0-9-]+)+", domain):
        return Outcome(False, "No domain to check", None, None, {}, [finding("domain:invalid", "availability", "warning", "No valid domain configured", f"“{domain}”", domain)])
    f = netguard.fetch(f"https://rdap.org/domain/{domain}", headers={"Accept": "application/rdap+json"}, timeout=15, max_bytes=512 * 1024)
    if not f.ok_transport or f.status != 200:
        detail = f.error or f"The registry answered HTTP {f.status}."
        return Outcome(True, "Expiry date unavailable", f.status, f.ms, {"domain": domain, "error": detail},
                       [finding("domain:unknown", "availability", "info", f"Couldn't read {domain}'s registration data", detail + " Not every registry publishes it.", domain)])
    try:
        data = json.loads(f.text())
        ev = next(e for e in data.get("events", []) if e.get("eventAction") in ("expiration", "registration expiration"))
        expires = datetime.fromisoformat(ev["eventDate"].replace("Z", "+00:00"))
    except (ValueError, StopIteration, KeyError):
        return Outcome(True, "The registry doesn't publish an expiry date", 200, f.ms, {"domain": domain},
                       [finding("domain:unknown", "availability", "info", f"{domain}: no expiry date published", "The registry's RDAP record has no expiration event.", domain)])
    days = int((_aware(expires) - utcnow()).total_seconds() // 86400)
    findings = []
    if days < 0:
        findings.append(finding("domain:expired", "availability", "critical", f"{domain} registration expired", f"Expired {expires.date()}. The site and email can stop working.", domain))
    elif days <= cfg.get("critical_days", 7):
        findings.append(finding("domain:expiring", "availability", "critical", f"{domain} expires in {days} days", f"Expires {expires.date()} — renew it now (or check auto-renew).", domain))
    elif days <= cfg.get("warn_days", 30):
        findings.append(finding("domain:expiring", "availability", "warning", f"{domain} expires in {days} days", f"Expires {expires.date()}.", domain))
    return Outcome(not findings, f"{domain} · expires in {days} days", 200, f.ms, {"domain": domain, "expires": iso(expires), "days_left": days}, findings)


# ── content change (needs stored baseline) ──────────────────────────────────
def normalise_page(html: str, ignore_numbers: bool = True) -> str:
    html = re.sub(r"(?is)<(script|style|noscript)[^>]*>.*?</\1>", " ", html)
    text = re.sub(r"(?s)<[^>]+>", " ", html)
    text = re.sub(r"&[a-z#0-9]+;", " ", text)
    if ignore_numbers:
        text = re.sub(r"\d+", "#", text)
    return re.sub(r"\s+", " ", text).strip()[:20000]


def evaluate_content(project, comp, cfg, session) -> Outcome:
    path = cfg.get("path") or "/"
    url = reg._full(project.url, path)
    f = netguard.fetch(url, timeout=15)
    if not f.ok_transport or not f.status or f.status >= 400:
        return Outcome(False, "Couldn't load the page", f.status, f.ms, {"error": f.error},
                       [finding(f"content:{path}:unreachable", "availability", "warning", f"{path} can't be loaded for the content check", f.error or f"HTTP {f.status}", path)])
    text = normalise_page(f.text(), cfg.get("ignore_numbers", True))
    digest = hashlib.sha256(text.encode()).hexdigest()
    fp = f"content:{comp.id}"
    row = session.exec(select(MaintSignal).where(MaintSignal.project_id == project.id, MaintSignal.fingerprint == fp)).first()
    if not row:  # first look: this is the baseline
        session.add(MaintSignal(project_id=project.id, fingerprint=fp, kind="content_baseline", message=text, release=digest, route=path, count=1))
        session.commit()
        return Outcome(True, f"Baseline saved for {path} ({len(text)} characters of text)", f.status, f.ms, {"baseline": digest[:12]}, [])
    if row.release == digest:
        return Outcome(True, f"{path} unchanged", f.status, f.ms, {"baseline": digest[:12]}, [])
    ratio = difflib.SequenceMatcher(None, row.message[:6000], text[:6000]).ratio()
    removed = [l[2:] for l in difflib.ndiff(row.message[:3000].split(". "), text[:3000].split(". ")) if l.startswith("- ")][:3]
    added = [l[2:] for l in difflib.ndiff(row.message[:3000].split(". "), text[:3000].split(". ")) if l.startswith("+ ")][:3]
    ev = {"similarity": round(ratio, 3), "baseline": row.release[:12], "now": digest[:12], "removed": removed, "added": added}
    if ratio >= cfg.get("min_similarity", 0.85):
        return Outcome(True, f"{path} changed slightly ({ratio:.0%} similar)", f.status, f.ms, ev, [])
    detail = f"Only {ratio:.0%} similar to the accepted version." + (f"\nRemoved: {' | '.join(x[:100] for x in removed)}" if removed else "") + (f"\nAdded: {' | '.join(x[:100] for x in added)}" if added else "")
    return Outcome(False, f"{path} content changed ({ratio:.0%} similar)", f.status, f.ms, ev,
                   [finding(f"content:{path}:changed", "security", "warning", f"{path} content changed significantly", detail + "\nIf this was intended, accept the change on the component.", path)])


def accept_content(project_id: str, component_id: str, session) -> bool:
    row = session.exec(select(MaintSignal).where(MaintSignal.project_id == project_id, MaintSignal.fingerprint == f"content:{component_id}")).first()
    if row:
        session.delete(row)
        session.commit()
    return row is not None


# ── heartbeat (push) ─────────────────────────────────────────────────────────
def record_ping(project_id: str, component_id: str, ok: bool, message: str, session) -> None:
    fp = f"hb:{component_id}" if ok else f"hbfail:{component_id}"
    row = session.exec(select(MaintSignal).where(MaintSignal.project_id == project_id, MaintSignal.fingerprint == fp)).first()
    now = utcnow()
    if not row:
        row = MaintSignal(project_id=project_id, fingerprint=fp, kind="heartbeat" if ok else "heartbeat_fail", first_seen=now)
    row.count += 1
    row.window_count += 1
    row.last_seen = now
    row.message = (message or "")[:300]
    session.add(row)
    session.commit()


def evaluate_heartbeat(project, comp, cfg, session) -> Outcome:
    ok_row = session.exec(select(MaintSignal).where(MaintSignal.project_id == project.id, MaintSignal.fingerprint == f"hb:{comp.id}")).first()
    fail_row = session.exec(select(MaintSignal).where(MaintSignal.project_id == project.id, MaintSignal.fingerprint == f"hbfail:{comp.id}")).first()
    if not ok_row and not fail_row:
        return Outcome(False, "Waiting for the first ping from your job", pending=True)
    every, grace = cfg.get("expected_every_min", 60), cfg.get("grace_min", 10)
    findings = []
    last = _aware(ok_row.last_seen) if ok_row else None
    age = int((utcnow() - last).total_seconds() // 60) if last else None
    if last is None or age > every + grace:
        findings.append(finding("heartbeat:missed", "jobs", "critical", f"{comp.name}: no ping for {age if age is not None else '—'} min", f"Expected every {every} min (+{grace} min grace). The job may have stopped, crashed or be stuck.", comp.name))
    if fail_row and fail_row.window_count:
        findings.append(finding("heartbeat:failed", "jobs", "critical", f"{comp.name} reported a failure", (fail_row.message or "The job pinged with status=fail.")[:300], comp.name))
        fail_row.window_count = 0
        session.add(fail_row)
        session.commit()
    ev = {"last_ping": iso(last), "minutes_since": age, "expected_every_min": every, "grace_min": grace, "pings": ok_row.count if ok_row else 0}
    return Outcome(not findings, f"Last ping {age} min ago" if age is not None else "Only failure pings so far", None, None, ev, findings)


# ── register ─────────────────────────────────────────────────────────────────
reg.REGISTRY.update({
    "heartbeat": {
        "name": "Cron & job heartbeat", "category": "jobs", "available": True, "types": None, "telemetry": True,
        "purpose": "Your scheduled jobs and workers ping a URL when they run; you're alerted when the pings stop or a job reports a failure.",
        "interval": 60, "min_interval": 60, "fail_threshold": 1, "recover_threshold": 1,
        "fields": [
            F("expected_every_min", "int", 60, "Expected every (minutes)", "How often the job runs", min=1, max=10080),
            F("grace_min", "int", 10, "Grace period (minutes)", "Extra time before alerting", min=0, max=1440),
        ],
        "check": None,
    },
    "content": {
        "name": "Content change", "category": "security", "available": True, "types": None,
        "purpose": "Alerts when a page's text changes a lot compared with the version you accepted — defacement, a broken CMS edit, a wrong deploy.",
        "interval": 3600, "min_interval": 300, "fail_threshold": 1, "recover_threshold": 1,
        "fields": [
            F("path", "str", "/", "Page", "Path to watch, e.g. / or /pricing"),
            F("min_similarity", "float", 0.85, "Alert below similarity", "0–1; 0.85 = alert when less than 85% of the text matches", min=0.1, max=0.99),
            F("ignore_numbers", "bool", True, "Ignore numbers", "Prices, dates and counters don't count as changes"),
        ],
        "check": None,
    },
    "dns": {
        "name": "DNS records", "category": "availability", "available": True, "types": None,
        "purpose": "Checks that your domain's records still point where they should (A, AAAA, CNAME, MX, TXT, NS).",
        "interval": 900, "min_interval": 300, "fail_threshold": 2, "recover_threshold": 1,
        "fields": [F("records", "list", [], "Records", "One per line: TYPE name [expected], e.g. A example.com 93.184.216.34 · MX example.com · TXT example.com v=spf1", max=15)],
        "check": check_dns,
    },
    "port": {
        "name": "Port reachability", "category": "availability", "available": True, "types": None,
        "purpose": "A TCP port answers — mail servers, databases exposed to your app servers, game or custom services.",
        "interval": 300, "min_interval": 60, "fail_threshold": 2, "recover_threshold": 2,
        "fields": [
            F("targets", "list", [], "Host:port", "One per line, e.g. mail.example.com:587 (public hosts only)", max=10),
            F("timeout_s", "int", 5, "Timeout (seconds)", min=1, max=30),
        ],
        "check": check_port,
    },
    "domain_expiry": {
        "name": "Domain expiry", "category": "availability", "available": True, "types": None,
        "purpose": "Warns before your domain registration expires (from the registry's public RDAP data).",
        "interval": 86400, "min_interval": 21600, "fail_threshold": 1, "recover_threshold": 1,
        "fields": [
            F("domain", "str", "", "Domain", "Defaults to the project's domain"),
            F("warn_days", "int", 30, "Warn within (days)", min=1, max=365),
            F("critical_days", "int", 7, "Critical within (days)", min=1, max=90),
        ],
        "check": check_domain_expiry,
    },
})

# validate list-based fields up front (a bad line is rejected on save, not at check time)
def _need(key, msg):
    def check(cfg):
        if not cfg.get(key):
            raise reg.ConfigError(msg)
    return check


def _validate_dns(cfg):
    _need("records", "Add at least one record, e.g. A example.com 93.184.216.34.")(cfg)
    parse_dns_rules(cfg["records"])


def _validate_port(cfg):
    _need("targets", "Add at least one host:port.")(cfg)
    parse_targets(cfg["targets"])


def _validate_content(cfg):
    if not str(cfg.get("path") or "/").startswith("/"):
        raise reg.ConfigError("The page must be a path starting with /.")


reg.REGISTRY["dns"]["validate"] = _validate_dns
reg.REGISTRY["port"]["validate"] = _validate_port
reg.REGISTRY["content"]["validate"] = _validate_content
_ = Optional
