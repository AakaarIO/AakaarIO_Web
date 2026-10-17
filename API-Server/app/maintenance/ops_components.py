# app/maintenance/ops_components.py
#
# Components for what a public scan can't see — without giving Maintenance IO
# database passwords or a way into private networks:
#
#   database        database health your app reports (push to a write-only
#                   URL, or we pull a JSON health endpoint you expose):
#                   reachability, query latency, connection-pool use,
#                   replication lag, slow queries, size
#   infrastructure  host metrics the same way: CPU, memory, disk, load, queue
#                   depth — a one-line cron script or any agent can send them
#   dependencies    known vulnerabilities in your packages, from OSV.dev (the
#                   open vulnerability database behind GitHub advisories,
#                   PyPI, Go, crates.io …) — from a lockfile / manifest URL or
#                   a package list
#
# Pushed reports are stored as one MaintSignal per component ("report:<id>").
# A report that stops arriving is itself an alert. Nothing here writes to the
# database or the host — monitoring only.

from __future__ import annotations

import json
import re
from typing import Optional
from urllib.parse import urlsplit

from sqlmodel import select

from app.maintenance import components as reg
from app.maintenance import netguard
from app.maintenance.components import ALL_TYPES, F, Outcome, finding
from app.maintenance.models import MaintSignal, iso, utcnow

MAX_REPORT = 16 * 1024


def _aware(dt):
    return dt.replace(tzinfo=utcnow().tzinfo) if dt is not None and dt.tzinfo is None else dt


def _num(v) -> Optional[float]:
    try:
        return None if v is None or isinstance(v, bool) else float(v)
    except (TypeError, ValueError):
        return None


# ── pushed / pulled reports ──────────────────────────────────────────────────
def record_report(project_id: str, component_id: str, payload: dict, s) -> None:
    fp = f"report:{component_id}"
    row = s.exec(select(MaintSignal).where(MaintSignal.project_id == project_id, MaintSignal.fingerprint == fp)).first()
    row = row or MaintSignal(project_id=project_id, fingerprint=fp, kind="report")
    row.message = json.dumps(payload)[:MAX_REPORT]
    row.count += 1
    row.last_seen = utcnow()
    s.add(row)
    s.commit()


def _latest(project, comp, cfg, secrets, s) -> tuple[Optional[dict], Optional[str], list]:
    """(report, received_at, findings) — pulled now in pull mode, else the last pushed report."""
    if cfg.get("mode") == "pull":
        url = cfg.get("url") or ""
        if not url:
            return None, None, [finding(f"{comp.kind}:config", "availability", "warning", "No health URL configured", "Pull mode needs the URL of your JSON health endpoint.", comp.name)]
        headers = {"Accept": "application/json"}
        if secrets.get("token"):
            headers["Authorization"] = f"Bearer {secrets['token']}"
        f = netguard.fetch(url, headers=headers, timeout=cfg.get("timeout_s", 10), max_bytes=64 * 1024)
        if not f.ok_transport or not f.status or f.status >= 500 and not f.body:
            return None, None, [finding(f"{comp.kind}:unreachable", "availability", "critical", f"{comp.name}: health endpoint unreachable", f.error or f"HTTP {f.status}", urlsplit(url).path or "/")]
        try:
            data = json.loads(f.text())
        except ValueError:
            return None, None, [finding(f"{comp.kind}:invalid", "availability", "warning", f"{comp.name}: health endpoint didn't return JSON", f"HTTP {f.status}", urlsplit(url).path or "/")]
        if not isinstance(data, dict):
            return None, None, [finding(f"{comp.kind}:invalid", "availability", "warning", f"{comp.name}: expected a JSON object", "", urlsplit(url).path or "/")]
        if f.status >= 400 and "ok" not in data:
            data["ok"] = False
        return data, iso(utcnow()), []
    row = s.exec(select(MaintSignal).where(MaintSignal.project_id == project.id, MaintSignal.fingerprint == f"report:{comp.id}")).first()
    if not row:
        return None, None, []
    age_min = (utcnow() - _aware(row.last_seen)).total_seconds() / 60
    try:
        data = json.loads(row.message or "{}")
    except ValueError:
        data = {}
    if age_min > cfg.get("stale_min", 15):
        return data, iso(row.last_seen), [finding(f"{comp.kind}:stale", "availability", "critical", f"{comp.name} stopped reporting", f"Last report {int(age_min)} min ago (expected every few minutes). The reporter, the host or the network may be down.", comp.name)]
    return data, iso(row.last_seen), []


def _pending(comp) -> Outcome:
    how = "send a report to its report URL" if (comp.config or {}).get("mode", "push") == "push" else "check the health URL"
    return Outcome(False, f"Waiting for the first report — {how}.", pending=True)


def evaluate_database(project, comp, cfg, secrets, s) -> Outcome:
    data, at, findings = _latest(project, comp, cfg, secrets, s)
    if data is None and not findings:
        return _pending(comp)
    d = data or {}
    if data is not None and d.get("ok") is False:
        findings.append(finding("database:down", "database", "critical", "Database unreachable", str(d.get("error") or "The app reported that it can't query the database.")[:300], comp.name))
    lat = _num(d.get("latency_ms"))
    if lat is not None and lat > cfg.get("max_latency_ms", 200):
        findings.append(finding("database:latency", "database", "critical" if lat > 5 * cfg.get("max_latency_ms", 200) else "warning", f"Database queries slow: {int(lat)} ms", f"Above your {cfg.get('max_latency_ms', 200)} ms threshold.", comp.name))
    conn, mx = _num(d.get("connections")), _num(d.get("max_connections"))
    if conn is not None and mx:
        pct = 100 * conn / mx
        if pct >= cfg.get("max_connections_pct", 80):
            findings.append(finding("database:connections", "database", "critical" if pct >= 95 else "warning", f"Connection pool {pct:.0f}% used ({int(conn)}/{int(mx)})", "New requests may wait for or fail to get a connection.", comp.name))
    lag = _num(d.get("replication_lag_s"))
    if lag is not None and lag > cfg.get("max_replication_lag_s", 30):
        findings.append(finding("database:replication", "database", "warning", f"Replication lag {int(lag)} s", f"Replicas are behind by more than {cfg.get('max_replication_lag_s', 30)} s — reads may be stale.", comp.name))
    slow = _num(d.get("slow_queries"))
    if slow is not None and slow > cfg.get("max_slow_queries", 10):
        findings.append(finding("database:slow_queries", "database", "warning", f"{int(slow)} slow queries in the last interval", "Check indexes and recent query changes.", comp.name))
    disk = _num(d.get("disk_used_pct"))
    if disk is not None and disk >= cfg.get("max_disk_pct", 85):
        findings.append(finding("database:disk", "database", "critical" if disk >= 95 else "warning", f"Database storage {disk:.0f}% full", "Writes fail when the disk is full.", comp.name))
    parts = [f"{int(lat)} ms" if lat is not None else None, f"{int(conn)}/{int(mx)} connections" if conn is not None and mx else None, f"lag {int(lag)} s" if lag is not None else None]
    summary = ("reachable" if d.get("ok", True) else "unreachable") + (" · " + " · ".join(p for p in parts if p) if any(parts) else "")
    return Outcome(not [f for f in findings if f["severity"] != "info"], f"{summary} (report {at[11:16] if at else '—'} UTC)", None, int(lat) if lat is not None else None, {"report": d, "received_at": at}, findings)


def evaluate_host(project, comp, cfg, secrets, s) -> Outcome:
    data, at, findings = _latest(project, comp, cfg, secrets, s)
    if data is None and not findings:
        return _pending(comp)
    d = data or {}
    host = str(d.get("host") or comp.name)[:80]
    for key, label, limit, crit in (("cpu_pct", "CPU", cfg.get("max_cpu_pct", 90), 98), ("mem_pct", "Memory", cfg.get("max_mem_pct", 90), 97), ("disk_pct", "Disk", cfg.get("max_disk_pct", 85), 95)):
        v = _num(d.get(key))
        if v is not None and v >= limit:
            findings.append(finding(f"infra:{key.split('_')[0]}", "performance", "critical" if v >= crit else "warning", f"{label} at {v:.0f}% on {host}", f"Above your {limit}% threshold.", host))
    load, cpus = _num(d.get("load1")), _num(d.get("cpus"))
    if load is not None and cpus and load > cfg.get("max_load_per_cpu", 2.0) * cpus:
        findings.append(finding("infra:load", "performance", "warning", f"Load {load:.1f} on {int(cpus)} CPUs ({host})", "Processes are waiting for CPU.", host))
    q = _num(d.get("queue_depth"))
    if q is not None and q > cfg.get("max_queue_depth", 1000):
        findings.append(finding("infra:queue", "performance", "warning", f"Job queue backlog: {int(q)}", "Workers aren't keeping up.", host))
    vals = [f"CPU {d['cpu_pct']:.0f}%" if _num(d.get("cpu_pct")) is not None else None, f"mem {d['mem_pct']:.0f}%" if _num(d.get("mem_pct")) is not None else None,
            f"disk {d['disk_pct']:.0f}%" if _num(d.get("disk_pct")) is not None else None]
    return Outcome(not findings, f"{host}: " + (" · ".join(v for v in vals if v) or "report received") + f" (report {at[11:16] if at else '—'} UTC)", None, None, {"report": d, "received_at": at}, findings)


# ── dependency vulnerabilities (OSV.dev) ─────────────────────────────────────
ECOSYSTEMS = {"npm": "npm", "pypi": "PyPI", "pip": "PyPI", "go": "Go", "maven": "Maven", "rubygems": "RubyGems", "gem": "RubyGems", "cargo": "crates.io",
              "crates.io": "crates.io", "nuget": "NuGet", "composer": "Packagist", "packagist": "Packagist"}
MAX_PACKAGES = 1000


def parse_packages(lines: list) -> list[dict]:
    out = []
    for line in lines:
        parts = line.split()
        if len(parts) != 3 or parts[0].lower() not in ECOSYSTEMS:
            raise reg.ConfigError(f"“{line}” — use: ecosystem name version, e.g. npm express 4.17.1 (ecosystems: npm, pypi, go, maven, rubygems, cargo, nuget, composer).")
        out.append({"ecosystem": ECOSYSTEMS[parts[0].lower()], "name": parts[1], "version": parts[2].lstrip("v=")})
    return out


def parse_manifest(url: str, text: str) -> tuple[list[dict], bool]:
    """Packages from package-lock.json / package.json / requirements.txt. (packages, exact_versions)."""
    name = urlsplit(url).path.rsplit("/", 1)[-1].lower()
    pk = []
    if name.endswith(".json"):
        data = json.loads(text)
        if isinstance(data.get("packages"), dict):  # package-lock v2/v3
            for path, meta in data["packages"].items():
                if path.startswith("node_modules/") and isinstance(meta, dict) and meta.get("version"):
                    pk.append({"ecosystem": "npm", "name": path.rsplit("node_modules/", 1)[-1], "version": meta["version"]})
            return pk, True
        if isinstance(data.get("dependencies"), dict) and data.get("lockfileVersion"):  # package-lock v1
            for n, meta in data["dependencies"].items():
                if isinstance(meta, dict) and meta.get("version"):
                    pk.append({"ecosystem": "npm", "name": n, "version": meta["version"]})
            return pk, True
        for section in ("dependencies", "devDependencies"):  # package.json: ranges → their base version
            for n, v in (data.get(section) or {}).items():
                m = re.match(r"^[\^~>=v ]*(\d+\.\d+\.\d+[\w.+-]*)", str(v))
                if m:
                    pk.append({"ecosystem": "npm", "name": n, "version": m.group(1)})
        return pk, False
    for line in text.splitlines():  # requirements.txt
        m = re.match(r"^\s*([A-Za-z0-9_.\-\[\]]+)\s*==\s*([A-Za-z0-9_.+-]+)", line)
        if m:
            pk.append({"ecosystem": "PyPI", "name": re.sub(r"\[.*\]", "", m.group(1)), "version": m.group(2)})
    return pk, True


def _sev(v: dict) -> str:
    s = str((v.get("database_specific") or {}).get("severity") or "").upper()
    return {"CRITICAL": "critical", "HIGH": "critical", "MODERATE": "warning", "MEDIUM": "warning", "LOW": "info"}.get(s, "warning")


def _fixed(v: dict, name: str) -> list:
    out = []
    for a in v.get("affected") or []:
        if (a.get("package") or {}).get("name") == name:
            for r in a.get("ranges") or []:
                out += [e["fixed"] for e in r.get("events") or [] if e.get("fixed")]
    return sorted(set(out))[:3]


def check_dependencies(project, comp, cfg, secrets) -> Outcome:
    packages, exact = [], True
    try:
        packages = parse_packages(cfg.get("packages") or [])
    except reg.ConfigError as e:
        return Outcome(False, "Invalid package list", None, None, {}, [finding("deps:config", "security", "warning", "Invalid package list", str(e), comp.name)])
    src = cfg.get("manifest_url") or ""
    if src:
        f = netguard.fetch(src, headers={"Authorization": f"Bearer {secrets['token']}"} if secrets.get("token") else None, timeout=20, max_bytes=8 * 1024 * 1024)
        if not f.ok_transport or f.status != 200:
            return Outcome(False, "Couldn't read the manifest", f.status, f.ms, {"manifest": src}, [finding("deps:manifest", "security", "warning", "Couldn't read the dependency manifest", f.error or f"HTTP {f.status}", src)])
        try:
            more, exact = parse_manifest(src, f.text())
        except ValueError:
            return Outcome(False, "Manifest isn't valid", f.status, f.ms, {"manifest": src}, [finding("deps:manifest", "security", "warning", "The dependency manifest isn't valid JSON", src, src)])
        packages += more
    uniq = list({(p["ecosystem"], p["name"], p["version"]): p for p in packages}.values())[:MAX_PACKAGES]
    if not uniq:
        return Outcome(False, "No packages to check — add a lockfile URL or a package list.", pending=True)
    q = {"queries": [{"package": {"name": p["name"], "ecosystem": p["ecosystem"]}, "version": p["version"]} for p in uniq]}
    r = netguard.fetch("https://api.osv.dev/v1/querybatch", method="POST", headers={"Content-Type": "application/json"}, body=json.dumps(q).encode(), timeout=30, max_bytes=4 * 1024 * 1024)
    if not r.ok_transport or r.status != 200:
        return Outcome(True, "Vulnerability database unavailable", r.status, r.ms, {}, [finding("deps:osv", "security", "info", "Couldn't reach OSV.dev", r.error or f"HTTP {r.status}", "osv.dev")])
    results = (json.loads(r.text()) or {}).get("results") or []
    hits = [(uniq[i], [v["id"] for v in (res or {}).get("vulns") or []]) for i, res in enumerate(results) if i < len(uniq) and (res or {}).get("vulns")]
    details: dict[str, dict] = {}
    for vid in list(dict.fromkeys(v for _, ids in hits for v in ids))[:40]:
        d = netguard.fetch(f"https://api.osv.dev/v1/vulns/{vid}", timeout=15, max_bytes=512 * 1024)
        if d.ok_transport and d.status == 200:
            try:
                details[vid] = json.loads(d.text())
            except ValueError:
                pass
    findings, ev = [], []
    for p, ids in hits:
        vs = [details.get(i, {"id": i}) for i in ids]
        sev = max((_sev(v) for v in vs), key=["info", "warning", "critical"].index)
        fixed = sorted({x for v in vs for x in _fixed(v, p["name"])})
        title = f"{p['name']} {p['version']}: {len(ids)} known vulnerabilit{'y' if len(ids) == 1 else 'ies'}"
        detail = "; ".join(f"{v['id']}: {str(v.get('summary') or '')[:90]}" for v in vs[:4]) + (f" — fixed in {', '.join(fixed)}" if fixed else "")
        findings.append(finding(f"deps:{p['ecosystem']}:{p['name']}", "security", sev, title, detail, f"{p['ecosystem']}:{p['name']}"))
        ev.append({**p, "vulns": ids[:20], "fixed": fixed, "severity": sev})
    note = "" if exact else " (package.json ranges — use a lockfile for exact versions)"
    bad = [f for f in findings if f["severity"] != "info"]
    return Outcome(not bad, f"{len(uniq)} packages checked · {len(findings)} vulnerable{note}", None, r.ms, {"vulnerable": ev[:100], "checked": len(uniq), "exact_versions": exact, "source": "osv.dev"}, findings)


def _validate_report(cfg):
    if cfg.get("mode") == "pull" and not cfg.get("url"):
        raise reg.ConfigError("Pull mode needs the health endpoint URL.")


def _validate_deps(cfg):
    parse_packages(cfg.get("packages") or [])
    if not cfg.get("packages") and not cfg.get("manifest_url"):
        raise reg.ConfigError("Add a lockfile / manifest URL or a package list.")


_REPORT_FIELDS = [
    F("mode", "select", "push", "How data arrives", "push: your app or a cron script POSTs reports to this component's report URL · pull: we fetch your JSON health endpoint", options=["push", "pull"]),
    F("url", "url", "", "Health endpoint URL (pull mode)", "Public https URL returning JSON"),
    F("token", "secret", None, "Bearer token for the endpoint (optional)", "Stored encrypted"),
    F("stale_min", "int", 15, "Alert when no report for (min)", min=2, max=1440),
]

reg.REGISTRY["database"] = {
    "name": "Database monitoring", "category": "database", "available": True, "types": ALL_TYPES, "telemetry": True,
    "purpose": "Reachability, query latency, connection-pool use, replication lag, slow queries and storage — reported by your app (no database password leaves your server).",
    "interval": 300, "min_interval": 60, "fail_threshold": 2, "recover_threshold": 2,
    "fields": _REPORT_FIELDS + [
        F("max_latency_ms", "int", 200, "Slow above (ms)", min=1, max=60000),
        F("max_connections_pct", "int", 80, "Connection pool warning at (%)", min=10, max=100),
        F("max_replication_lag_s", "int", 30, "Replication lag above (s)", min=1, max=86400),
        F("max_slow_queries", "int", 10, "Slow queries per report above", min=0, max=1000000),
        F("max_disk_pct", "int", 85, "Storage warning at (%)", min=10, max=100),
    ],
    "check": None, "validate": _validate_report, "waiting": "Waiting for the first database report",
}
reg.REGISTRY["infrastructure"] = {
    "name": "Infrastructure metrics", "category": "performance", "available": True, "types": ALL_TYPES, "telemetry": True,
    "purpose": "CPU, memory, disk, load and job-queue backlog from your servers — one cron line or any agent sends them.",
    "interval": 300, "min_interval": 60, "fail_threshold": 2, "recover_threshold": 2,
    "fields": _REPORT_FIELDS + [
        F("max_cpu_pct", "int", 90, "CPU warning at (%)", min=10, max=100),
        F("max_mem_pct", "int", 90, "Memory warning at (%)", min=10, max=100),
        F("max_disk_pct", "int", 85, "Disk warning at (%)", min=10, max=100),
        F("max_load_per_cpu", "float", 2.0, "Load per CPU above", min=0.5, max=50),
        F("max_queue_depth", "int", 1000, "Queue backlog above", min=1, max=100000000),
    ],
    "check": None, "validate": _validate_report, "waiting": "Waiting for the first server report",
}
reg.REGISTRY["dependencies"] = {
    "name": "Dependency vulnerabilities", "category": "security", "available": True, "types": ALL_TYPES,
    "purpose": "Known vulnerabilities in your packages (npm, PyPI, Go, Maven, RubyGems, crates.io, NuGet, Packagist) from OSV.dev, with the fixed versions.",
    "interval": 86400, "min_interval": 3600, "fail_threshold": 1, "recover_threshold": 1,
    "fields": [
        F("manifest_url", "url", "", "Lockfile / manifest URL", "Raw https URL of package-lock.json, package.json or requirements.txt (e.g. raw.githubusercontent.com/…)"),
        F("token", "secret", None, "Token for a private manifest URL (optional)", "Sent as a Bearer token; stored encrypted"),
        F("packages", "list", [], "Extra packages", "ecosystem name version — e.g. npm express 4.17.1", max=500),
    ],
    "check": check_dependencies, "validate": _validate_deps,
}

REPORT_KINDS = ("database", "infrastructure")
