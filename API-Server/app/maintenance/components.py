# app/maintenance/components.py
#
# The component registry: every monitoring component Maintenance IO knows,
# its configuration schema, and the check that runs it.
#
# A check returns an Outcome — never raises — with:
#   ok          no finding of warning severity or worse
#   summary     one line for the UI
#   evidence    what was observed (status codes, timings, errors, products …)
#   findings    [{key, category, severity, title, detail, affected}] — each key
#               is one potential incident (incidents.py deduplicates on it)
#
# Components that need something this server doesn't have (a database agent,
# OpenTelemetry collector, dependency scanner) are listed with available=False
# and the reason, so the UI shows them as unavailable instead of pretending.

from __future__ import annotations

import base64
import json
import re
import statistics
from dataclasses import dataclass, field
from datetime import timedelta
from typing import Any, Callable, Optional
from urllib.parse import urljoin, urlsplit

from app.maintenance import netguard
from app.maintenance.models import utcnow


class ConfigError(Exception):
    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


@dataclass
class Outcome:
    ok: bool
    summary: str
    status_code: Optional[int] = None
    latency_ms: Optional[int] = None
    evidence: dict = field(default_factory=dict)
    findings: list = field(default_factory=list)
    pending: bool = False  # nothing to evaluate yet (e.g. SDK not installed) — not a pass, not a failure


def finding(key, category, severity, title, detail="", affected=""):
    return {"key": key, "category": category, "severity": severity, "title": title[:200], "detail": str(detail)[:1500], "affected": str(affected)[:300]}


# ── config schema helpers ───────────────────────────────────────────────────
# field: (name, type, default, label, help, extra)
#   types: str, url, int, float, bool, select, list, endpoints, secret
def F(name, type_, default=None, label="", help_="", **extra):
    return {"name": name, "type": type_, "default": default, "label": label or name.replace("_", " ").capitalize(), "help": help_, **extra}


def _clean_list(v, max_items=20, max_len=300):
    if isinstance(v, str):
        v = [x.strip() for x in re.split(r"[\n,]", v)]
    if not isinstance(v, list):
        raise ConfigError("Expected a list.")
    out = [str(x).strip()[:max_len] for x in v if str(x).strip()]
    if len(out) > max_items:
        raise ConfigError(f"At most {max_items} entries.")
    return out


def validate_config(defn: dict, raw: dict, base_url: str = "") -> tuple[dict, dict]:
    """(config, secrets) from user input; raises ConfigError with a readable message."""
    raw = raw or {}
    cfg, secrets = {}, {}
    for f in defn["fields"]:
        name, t = f["name"], f["type"]
        v = raw.get(name, f["default"])
        if t == "secret":
            if raw.get(name):
                secrets[name] = str(raw[name])[:4000]
            continue
        try:
            if v is None or v == "":
                v = f["default"]
            if t == "int":
                v = int(v)
                if "min" in f and v < f["min"] or "max" in f and v > f["max"]:
                    raise ConfigError(f"{f['label']} must be between {f.get('min')} and {f.get('max')}.")
            elif t == "float":
                v = float(v)
                if "min" in f and v < f["min"] or "max" in f and v > f["max"]:
                    raise ConfigError(f"{f['label']} must be between {f.get('min')} and {f.get('max')}.")
            elif t == "bool":
                v = bool(v)
            elif t == "select":
                if v not in f["options"]:
                    raise ConfigError(f"{f['label']} must be one of: {', '.join(f['options'])}.")
            elif t == "list":
                v = _clean_list(v or [], f.get("max", 20))
            elif t == "url":
                v = (v or "").strip()
                if v:
                    netguard.validate_url(v)
            elif t == "endpoints":
                v = _endpoints(v or [], base_url)
            elif t == "str":
                v = str(v or "")[: f.get("max_len", 300)]
        except (TypeError, ValueError) as e:
            if isinstance(e, ConfigError):
                raise
            raise ConfigError(f"{f['label']}: {e}") from None
        cfg[name] = v
    if defn.get("validate"):
        defn["validate"](cfg)  # component-specific rules (raises ConfigError)
    return cfg, secrets


def _endpoints(items, base_url):
    if not isinstance(items, list) or not items:
        raise ConfigError("Add at least one endpoint.")
    if len(items) > 15:
        raise ConfigError("At most 15 endpoints per component.")
    out = []
    for it in items:
        if isinstance(it, str):
            it = {"path": it}
        if not isinstance(it, dict):
            raise ConfigError("Each endpoint is {path or url, method, …}.")
        method = str(it.get("method") or "GET").upper()
        if method not in ("GET", "HEAD", "POST"):
            raise ConfigError("Endpoint checks use GET, HEAD or POST (monitoring never sends PUT/PATCH/DELETE).")
        target = str(it.get("url") or it.get("path") or "").strip()
        if not target:
            raise ConfigError("Each endpoint needs a path or URL.")
        full = target if target.startswith(("http://", "https://")) else urljoin(base_url.rstrip("/") + "/", target.lstrip("/"))
        netguard.validate_url(full)
        out.append({
            "name": str(it.get("name") or target)[:80], "method": method, "url": full,
            "expected_status": str(it.get("expected_status") or "200-299")[:20],
            "max_latency_ms": int(it.get("max_latency_ms") or 2000),
            "required_fields": _clean_list(it.get("required_fields") or [], 20, 100),
            "body": str(it.get("body") or "")[:4000] if method == "POST" else "",
        })
    return out


def _status_ok(code: Optional[int], spec: str) -> bool:
    if code is None:
        return False
    for part in str(spec).split(","):
        part = part.strip()
        if "-" in part:
            lo, hi = part.split("-", 1)
            if int(lo) <= code <= int(hi):
                return True
        elif part and int(part) == code:
            return True
    return False


def _full(base: str, route: str) -> str:
    return route if route.startswith(("http://", "https://")) else urljoin(base.rstrip("/") + "/", route.lstrip("/"))


def _transport_finding(key_base, route, f: netguard.Fetched, category="availability"):
    titles = {
        "dns": "doesn't resolve (DNS)", "timeout": "timed out", "tls": "has a TLS / certificate error", "connect": "refused the connection",
        "blocked": "can't be checked (non-public address)", "too_large": "returned a response that's too large", "invalid": "has an invalid address",
        "too_many_redirects": "redirects too many times",
    }
    sev = "warning" if f.error_kind in ("blocked", "invalid", "too_large") else "critical"
    return finding(f"{key_base}:down", category, sev, f"{route} {titles.get(f.error_kind, 'is unreachable')}", f.error, route)


# ── checks ───────────────────────────────────────────────────────────────────
def check_uptime(project, comp, cfg, secrets) -> Outcome:
    routes = cfg.get("routes") or ["/"]
    findings, ev, lat = [], [], []
    for route in routes[:10]:
        url = _full(project.url, route)
        f = netguard.fetch(url, timeout=cfg.get("timeout_s", 10))
        ev.append({"route": route, "url": url, "status": f.status, "ms": f.ms, "error_kind": f.error_kind, "error": f.error, "redirects": len(f.redirects), "bytes": len(f.body)})
        key = f"uptime:{route}"
        if not f.ok_transport:
            findings.append(_transport_finding(key, route, f))
            continue
        lat.append(f.ms)
        if not _status_ok(f.status, cfg.get("expected_status", "200-399")):
            sev = "critical" if f.status >= 500 else "warning"
            findings.append(finding(f"{key}:http", "availability", sev, f"{route} returns HTTP {f.status}", f"Expected {cfg.get('expected_status')}; got {f.status}.", route))
        elif cfg.get("keyword") and cfg["keyword"] not in f.text():
            findings.append(finding(f"{key}:content", "availability", "warning", f"{route} is missing the expected text", f"“{cfg['keyword']}” wasn't found in the page — it may be blank or showing an error.", route))
    failing = len({x["affected"] for x in findings})
    avg = int(sum(lat) / len(lat)) if lat else None
    summary = f"All {len(routes)} route{'s' if len(routes) != 1 else ''} up · {avg} ms" if not findings else f"{failing} of {len(routes)} route{'s' if len(routes) != 1 else ''} failing"
    first = ev[0] if ev else {}
    return Outcome(not any(x["severity"] != "info" for x in findings), summary, first.get("status"), avg, {"routes": ev}, findings)


def check_api(project, comp, cfg, secrets) -> Outcome:
    headers = {}
    if cfg.get("auth_header_name") and secrets.get("auth_header_value"):
        headers[cfg["auth_header_name"]] = secrets["auth_header_value"]
    findings, ev, lat = [], [], []
    for ep in cfg.get("endpoints", []):
        h = dict(headers)
        if ep["method"] == "POST" and ep.get("body"):
            h.setdefault("Content-Type", "application/json")
        f = netguard.fetch(ep["url"], method=ep["method"], headers=h, body=ep.get("body", "").encode() or None, timeout=cfg.get("timeout_s", 10))
        rec = {"endpoint": ep["name"], "method": ep["method"], "url": ep["url"], "status": f.status, "ms": f.ms, "error": f.error}
        key = f"api:{ep['name']}"
        if not f.ok_transport:
            findings.append(_transport_finding(key, ep["name"], f, "api"))
            ev.append(rec)
            continue
        lat.append(f.ms)
        if not _status_ok(f.status, ep["expected_status"]):
            if f.status in (401, 403):
                findings.append(finding(f"{key}:auth", "api", "warning", f"{ep['name']}: credentials rejected (HTTP {f.status})", "The endpoint refused the monitoring credentials — they may have expired or been rotated.", ep["name"]))
            else:
                findings.append(finding(f"{key}:http", "api", "critical" if f.status >= 500 else "warning", f"{ep['name']} returns HTTP {f.status}", f"Expected {ep['expected_status']}; body starts: {f.text(300)!r}", ep["name"]))
        else:
            if f.ms > ep["max_latency_ms"]:
                findings.append(finding(f"{key}:slow", "performance", "warning", f"{ep['name']} is slow ({f.ms} ms)", f"Above the {ep['max_latency_ms']} ms limit.", ep["name"]))
            if ep.get("required_fields"):
                try:
                    data = json.loads(f.text())
                    missing = [k for k in ep["required_fields"] if _dig(data, k) is _MISSING]
                except ValueError:
                    missing = ["(response is not JSON)"]
                if missing:
                    findings.append(finding(f"{key}:schema", "api", "warning", f"{ep['name']}: response is missing {', '.join(missing[:5])}", "The response no longer matches the expected shape.", ep["name"]))
        ev.append(rec)
    n = len(cfg.get("endpoints", []))
    avg = int(sum(lat) / len(lat)) if lat else None
    bad = len({x["affected"] for x in findings if x["severity"] != "info"})
    return Outcome(bad == 0, f"{n - bad} of {n} endpoints healthy" + (f" · {avg} ms" if avg else ""), None, avg, {"endpoints": ev}, findings)


_MISSING = object()


def _dig(data, path):
    cur = data
    for part in path.split("."):
        if isinstance(cur, dict) and part in cur:
            cur = cur[part]
        elif isinstance(cur, list) and part.isdigit() and int(part) < len(cur):
            cur = cur[int(part)]
        else:
            return _MISSING
    return cur


def check_ssl(project, comp, cfg, secrets) -> Outcome:
    hosts = cfg.get("hosts") or [urlsplit(project.url).hostname]
    findings, ev = [], []
    for host in hosts[:10]:
        c = netguard.certificate(host)
        ev.append({"host": host, **c})
        if not c["ok"]:
            findings.append(finding(f"ssl:{host}:invalid", "security", "critical" if c.get("kind") == "tls" else "warning", f"{host}: {('certificate problem' if c.get('kind') == 'tls' else 'TLS check failed')}", c["error"], host))
        elif c["days_left"] < 0:
            findings.append(finding(f"ssl:{host}:expired", "security", "critical", f"{host}: certificate expired", f"Expired {c['not_after']}.", host))
        elif c["days_left"] <= cfg.get("critical_days", 7):
            findings.append(finding(f"ssl:{host}:expiring", "security", "critical", f"{host}: certificate expires in {c['days_left']} days", f"Expires {c['not_after']} — renewal hasn't happened.", host))
        elif c["days_left"] <= cfg.get("warn_days", 21):
            findings.append(finding(f"ssl:{host}:expiring", "security", "warning", f"{host}: certificate expires in {c['days_left']} days", f"Expires {c['not_after']}.", host))
    days = [e.get("days_left") for e in ev if e.get("ok")]
    return Outcome(not findings, f"{len(hosts)} certificate{'s' if len(hosts) != 1 else ''} · earliest expiry in {min(days)} days" if days else "Certificate check failed", None, None, {"hosts": ev}, findings)


SECURITY_HEADERS = [
    ("strict-transport-security", "HSTS", "warning", True),
    ("content-security-policy", "Content-Security-Policy", "info", False),
    ("x-content-type-options", "X-Content-Type-Options", "info", False),
    ("referrer-policy", "Referrer-Policy", "info", False),
]


def check_security(project, comp, cfg, secrets) -> Outcome:
    f = netguard.fetch(project.url, timeout=10)
    if not f.ok_transport:
        return Outcome(False, "Couldn't load the site", None, f.ms, {"error": f.error}, [_transport_finding("security:site", "/", f, "security")])
    https = (f.final_url or project.url).startswith("https://")
    findings = []
    for header, label, sev, https_only in SECURITY_HEADERS:
        if https_only and not https:
            continue
        if header not in f.headers:
            findings.append(finding(f"security:header:{header}", "security", sev, f"Missing {label} header", f"The response has no {label} header.", project.url))
    if "x-frame-options" not in f.headers and "frame-ancestors" not in f.headers.get("content-security-policy", ""):
        findings.append(finding("security:header:framing", "security", "info", "Pages can be framed by other sites", "Set X-Frame-Options or CSP frame-ancestors to prevent clickjacking.", project.url))
    if not https:
        findings.append(finding("security:no-https", "security", "warning", "The site is served without HTTPS", "Visitors' traffic isn't encrypted.", project.url))
    server = f.headers.get("server", "")
    if re.search(r"/\d", server):
        findings.append(finding("security:server-version", "security", "info", "Server version is disclosed", f"Server: {server}", project.url))
    cookie = f.headers.get("set-cookie", "")
    if cookie and https and "secure" not in cookie.lower():
        findings.append(finding("security:cookie-secure", "security", "warning", "A cookie is set without the Secure flag", cookie.split(";")[0][:60], project.url))
    worst = [x for x in findings if x["severity"] != "info"]
    return Outcome(not worst, f"{len(worst)} warning{'s' if len(worst) != 1 else ''}, {len(findings) - len(worst)} suggestion{'s' if len(findings) - len(worst) != 1 else ''} (passive check)", f.status, f.ms, {"headers": {k: v for k, v in f.headers.items() if k in {h[0] for h in SECURITY_HEADERS} or k in ("server", "x-frame-options")}}, findings)


def check_performance(project, comp, cfg, secrets, history: Optional[list] = None) -> Outcome:
    f = netguard.fetch(project.url, timeout=20)
    if not f.ok_transport:
        return Outcome(False, "Couldn't load the page", None, f.ms, {"error": f.error}, [_transport_finding("perf:page", "/", f, "performance")])
    kb = len(f.body) // 1024
    findings = []
    limit = cfg.get("max_response_ms", 1500)
    if f.ms > limit:
        findings.append(finding("perf:slow", "performance", "critical" if f.ms > limit * 3 else "warning", f"Homepage responds slowly ({f.ms} ms)", f"Above the {limit} ms threshold.", "/"))
    base = [h for h in (history or []) if h]
    baseline = int(statistics.median(base)) if len(base) >= 5 else None
    if baseline and f.ms > max(800, baseline * cfg.get("anomaly_factor", 3.0)):
        findings.append(finding("perf:anomaly", "performance", "warning", f"Response time jumped to {f.ms} ms (usually ~{baseline} ms)", "Compared with the median of the last 24 hours.", "/"))
    if kb > cfg.get("max_page_kb", 3000):
        findings.append(finding("perf:heavy", "performance", "info", f"Homepage HTML is {kb} KB", "Large pages load slowly on mobile networks.", "/"))
    ev = {"ms": f.ms, "kb": kb, "status": f.status, "baseline_ms": baseline, "cache_control": f.headers.get("cache-control"), "compressed": f.headers.get("content-encoding")}
    return Outcome(not any(x["severity"] != "info" for x in findings), f"{f.ms} ms" + (f" · usual {baseline} ms" if baseline else ""), f.status, f.ms, ev, findings)


# frontend + commerce read aggregated signals; they're evaluated in scheduler.py
# with database access (see evaluate_frontend / evaluate_commerce_events).


# ── e-commerce inventory adapters (read-only) ───────────────────────────────
def _num(v):
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return None


def _custom_products(cfg, secrets):
    headers = {"Accept": "application/json"}
    if cfg.get("auth_header_name") and secrets.get("token"):
        headers[cfg["auth_header_name"]] = secrets["token"]
    f = netguard.fetch(cfg["store_url"], headers=headers, timeout=20)
    if not f.ok_transport or f.status != 200:
        raise RuntimeError(f.error or f"The products endpoint returned HTTP {f.status}.")
    data = json.loads(f.text())
    items = data if isinstance(data, list) else next((data[k] for k in ("products", "items", "data") if isinstance(data, dict) and isinstance(data.get(k), list)), None)
    if items is None:
        raise RuntimeError("Expected a JSON list of products (or {products: [...]}).")
    out = []
    for p in items[:5000]:
        if not isinstance(p, dict):
            continue
        stock = next((p[k] for k in ("stock", "inventory", "quantity", "inventory_quantity", "stock_quantity") if k in p), None)
        out.append({"sku": str(p.get("sku") or p.get("id") or "")[:80], "name": str(p.get("name") or p.get("title") or p.get("sku") or "?")[:120], "stock": _num(stock), "price": p.get("price"), "available": p.get("available", p.get("in_stock"))})
    return out


def _shopify_products(cfg, secrets):
    shop = cfg["store_url"].strip().replace("https://", "").replace("http://", "").strip("/")
    if not shop.endswith(".myshopify.com"):
        raise RuntimeError("Use your store's myshopify.com address (e.g. my-store.myshopify.com).")
    url = f"https://{shop}/admin/api/2024-10/products.json?limit=250&fields=id,title,handle,status,variants"
    out = []
    for _ in range(8):
        f = netguard.fetch(url, headers={"X-Shopify-Access-Token": secrets.get("token", ""), "Accept": "application/json"}, timeout=20)
        if not f.ok_transport or f.status != 200:
            raise RuntimeError(f.error or ("Shopify rejected the access token (it needs read_products / read_inventory)." if f.status in (401, 403) else f"Shopify returned HTTP {f.status}."))
        for p in json.loads(f.text()).get("products", []):
            for v in p.get("variants", []):
                name = p.get("title", "?") + ("" if v.get("title") in (None, "Default Title") else f" — {v['title']}")
                tracked = v.get("inventory_management") == "shopify"
                out.append({"sku": v.get("sku") or str(v.get("id")), "name": name[:120], "stock": _num(v.get("inventory_quantity")) if tracked else None, "price": v.get("price"), "available": p.get("status") == "active"})
        m = re.search(r'<([^>]+)>;\s*rel="next"', f.headers.get("link", ""))
        if not m:
            break
        url = m.group(1)
    return out


def _woo_products(cfg, secrets):
    site = cfg["store_url"].rstrip("/")
    auth = base64.b64encode(f"{secrets.get('consumer_key', '')}:{secrets.get('consumer_secret', '')}".encode()).decode()
    out = []
    for page in range(1, 11):
        f = netguard.fetch(f"{site}/wp-json/wc/v3/products?per_page=100&page={page}", headers={"Authorization": f"Basic {auth}", "Accept": "application/json"}, timeout=20)
        if not f.ok_transport or f.status != 200:
            raise RuntimeError(f.error or ("WooCommerce rejected the API keys (they need Read access)." if f.status in (401, 403) else f"WooCommerce returned HTTP {f.status}."))
        items = json.loads(f.text())
        for p in items:
            out.append({"sku": p.get("sku") or str(p.get("id")), "name": str(p.get("name", "?"))[:120], "stock": _num(p.get("stock_quantity")) if p.get("manage_stock") else None, "price": p.get("price"), "available": p.get("stock_status") != "outofstock" and p.get("status") == "publish"})
        if len(items) < 100:
            break
    return out


ADAPTERS = {"custom_json": _custom_products, "shopify": _shopify_products, "woocommerce": _woo_products}


def check_inventory(project, comp, cfg, secrets) -> Outcome:
    try:
        products = ADAPTERS[cfg["platform"]](cfg, secrets)
    except (RuntimeError, ValueError, KeyError) as e:
        return Outcome(False, "Couldn't read the store", None, None, {"error": str(e)}, [finding("commerce:connection", "commerce", "warning", "Inventory can't be read from the store", str(e), cfg.get("store_url", ""))])
    threshold = cfg.get("low_stock_threshold", 10)
    critical = {}
    for entry in cfg.get("critical_skus", []):
        sku, _, t = entry.partition(":")
        critical[sku.strip()] = int(t) if t.strip().isdigit() else threshold
    tracked = [p for p in products if p["stock"] is not None]
    findings, low, out_of = [], [], []
    for p in tracked:
        t = critical.get(p["sku"], threshold)
        if p["sku"] in critical and p["stock"] < t:
            findings.append(finding(
                f"commerce:sku:{p['sku']}", "commerce", "critical",
                f"{'Out of stock' if p['stock'] <= 0 else 'Low stock'}: {p['name']} has {max(p['stock'], 0)} unit{'s' if p['stock'] != 1 else ''} remaining",
                f"Your threshold for this product is {t}. Review replenishment or update the product's availability.", f"{p['name']} ({p['sku']})",
            ))
        elif p["stock"] <= 0:
            out_of.append(p)
        elif p["stock"] < threshold:
            low.append(p)
    fmt = lambda ps: "\n".join(f"• {p['name']} ({p['sku']}): {p['stock']}" for p in sorted(ps, key=lambda p: p["stock"])[:15]) + (f"\n… and {len(ps) - 15} more" if len(ps) > 15 else "")
    if low:
        findings.append(finding("commerce:low_stock", "commerce", "warning", f"Low inventory: {len(low)} product{'s' if len(low) != 1 else ''} below {threshold} units", fmt(low), ", ".join(p["sku"] for p in low[:10])))
    if out_of:
        findings.append(finding("commerce:out_of_stock", "commerce", "warning", f"{len(out_of)} product{'s' if len(out_of) != 1 else ''} out of stock", fmt(out_of), ", ".join(p["sku"] for p in out_of[:10])))
    if cfg.get("check_missing_price", True):
        no_price = [p for p in products if p.get("price") in (None, "", "0", "0.00", 0)]
        if no_price:
            findings.append(finding("commerce:missing_price", "commerce", "warning", f"{len(no_price)} product{'s have' if len(no_price) != 1 else ' has'} no price", fmt([{**p, 'stock': '—'} for p in no_price]), ", ".join(p["sku"] for p in no_price[:10])))
    ev = {
        "platform": cfg["platform"], "products": len(products), "tracked": len(tracked), "untracked": len(products) - len(tracked),
        "low": [{"sku": p["sku"], "name": p["name"], "stock": p["stock"]} for p in low[:50]],
        "out_of_stock": [{"sku": p["sku"], "name": p["name"]} for p in out_of[:50]],
        "critical": [{"sku": s, "threshold": t, "stock": next((p["stock"] for p in tracked if p["sku"] == s), None)} for s, t in critical.items()],
        "threshold": threshold,
    }
    bad = [x for x in findings if x["severity"] != "info"]
    return Outcome(not bad, f"{len(products)} products · {len(low)} low · {len(out_of)} out of stock", None, None, ev, findings)


# ── the registry ─────────────────────────────────────────────────────────────
ALL_TYPES = None

REGISTRY: dict[str, dict] = {
    "uptime": {
        "name": "Website uptime", "category": "availability", "available": True, "types": ALL_TYPES,
        "purpose": "Availability, HTTP status, DNS, TLS and connection failures for your key pages.",
        "interval": 300, "min_interval": 60, "fail_threshold": 2, "recover_threshold": 2,
        "fields": [
            F("routes", "list", ["/"], "Pages to check", "Paths like /, /pricing, /checkout (one per line)", max=10),
            F("expected_status", "str", "200-399", "Healthy status codes", "e.g. 200-399 or 200,204"),
            F("keyword", "str", "", "Expected text (optional)", "Alert if this text is missing — catches blank or error pages"),
            F("timeout_s", "int", 10, "Timeout (seconds)", min=2, max=30),
        ],
        "check": check_uptime,
    },
    "api": {
        "name": "Backend & API", "category": "api", "available": True, "types": ALL_TYPES,
        "purpose": "Endpoint health, status codes, latency, timeouts and response shape — with stored credentials.",
        "interval": 300, "min_interval": 60, "fail_threshold": 2, "recover_threshold": 2,
        "fields": [
            F("endpoints", "endpoints", [], "Endpoints", "Method, path or URL, expected status, max latency, required JSON fields"),
            F("auth_header_name", "str", "", "Auth header name (optional)", "e.g. Authorization or X-API-Key"),
            F("auth_header_value", "secret", None, "Auth header value", "Stored encrypted; never shown again"),
            F("timeout_s", "int", 10, "Timeout (seconds)", min=2, max=30),
        ],
        "check": check_api,
    },
    "ssl": {
        "name": "SSL / TLS certificates", "category": "security", "available": True, "types": ALL_TYPES, "requires_https": True,
        "purpose": "Certificate validity, trust and expiry for your domains.",
        "interval": 21600, "min_interval": 3600, "fail_threshold": 1, "recover_threshold": 1,
        "fields": [
            F("hosts", "list", [], "Domains (optional)", "Defaults to the project's domain", max=10),
            F("warn_days", "int", 21, "Warn when expiring within (days)", min=1, max=90),
            F("critical_days", "int", 7, "Critical within (days)", min=1, max=60),
        ],
        "check": check_ssl,
    },
    "security": {
        "name": "Security headers", "category": "security", "available": True, "types": ALL_TYPES,
        "purpose": "Passive review of HTTPS, security headers and cookie flags (no intrusive scanning).",
        "interval": 86400, "min_interval": 3600, "fail_threshold": 1, "recover_threshold": 1,
        "fields": [],
        "check": check_security,
    },
    "performance": {
        "name": "Performance", "category": "performance", "available": True, "types": ALL_TYPES,
        "purpose": "Response time against a threshold and against your own 24-hour baseline; page weight.",
        "interval": 900, "min_interval": 120, "fail_threshold": 2, "recover_threshold": 2,
        "fields": [
            F("max_response_ms", "int", 1500, "Slow above (ms)", min=100, max=60000),
            F("anomaly_factor", "float", 3.0, "Anomaly when slower than baseline ×", min=1.5, max=20),
            F("max_page_kb", "int", 3000, "Heavy page above (KB)", min=50, max=50000),
        ],
        "check": check_performance,
    },
    "frontend": {
        "name": "Frontend monitoring", "category": "frontend", "available": True, "types": ALL_TYPES, "telemetry": True,
        "purpose": "JavaScript errors, failed requests, missing assets and Core Web Vitals from real visitors (browser snippet).",
        "interval": 300, "min_interval": 60, "fail_threshold": 1, "recover_threshold": 2,
        "fields": [
            F("error_threshold", "int", 5, "Alert at JS errors per interval", min=1, max=10000),
            F("failed_request_threshold", "int", 5, "Alert at failed requests per interval", min=1, max=10000),
            F("lcp_poor_ms", "int", 4000, "Poor LCP above (ms)", min=1000, max=20000),
            F("cls_poor", "float", 0.25, "Poor CLS above", min=0.01, max=2),
        ],
        "check": None,  # evaluated from signals (scheduler.evaluate_frontend)
    },
    "deployment": {
        "name": "Deployment monitoring", "category": "deployment", "available": True, "types": ALL_TYPES, "requires_deployer": True,
        "purpose": "Failed releases and post-deployment regressions for apps deployed with Deployer.io — with rollback.",
        "interval": 300, "min_interval": 60, "fail_threshold": 1, "recover_threshold": 1,
        "fields": [F("regression_window_min", "int", 60, "Correlate incidents with releases within (minutes)", min=5, max=1440)],
        "check": None,  # needs database access (scheduler.evaluate_deployment)
    },
    "commerce": {
        "name": "E-commerce operations", "category": "commerce", "available": True, "types": ("ecommerce",),
        "purpose": "Low stock, out-of-stock and unpriced products (read-only), plus checkout / payment failure rates from order events.",
        "interval": 900, "min_interval": 300, "fail_threshold": 1, "recover_threshold": 1,
        "fields": [
            F("platform", "select", "custom_json", "Store platform", options=["custom_json", "shopify", "woocommerce"]),
            F("store_url", "url", "", "Store / products endpoint", "Shopify: my-store.myshopify.com · WooCommerce: your site · Custom: a JSON products URL"),
            F("token", "secret", None, "Access token / API key", "Shopify Admin API token or your custom API key"),
            F("auth_header_name", "str", "", "Custom API: auth header name"),
            F("consumer_key", "secret", None, "WooCommerce consumer key"),
            F("consumer_secret", "secret", None, "WooCommerce consumer secret"),
            F("low_stock_threshold", "int", 10, "Low stock below (units)", min=0, max=100000),
            F("critical_skus", "list", [], "Critical products", "SKU or SKU:threshold, one per line", max=200),
            F("check_missing_price", "bool", True, "Alert on products without a price"),
            F("order_failure_rate_pct", "float", 5.0, "Checkout / payment failure alert above (%)", min=0.1, max=100),
            F("min_orders_for_rate", "int", 10, "Minimum orders per interval before rating", min=1, max=100000),
        ],
        "check": check_inventory,
    },
    # database, infrastructure, dependencies: ops_components.py · api_usage: usage.py
}


def public_registry(project=None) -> list[dict]:
    out = []
    for key, d in REGISTRY.items():
        reason = d.get("reason", "")
        available = d["available"]
        if project is not None and available:
            if d.get("requires_deployer") and project.source != "deployer":
                available, reason = False, "Only for apps deployed with Deployer.io (it reads their releases)."
            elif d.get("requires_https") and not (project.url or "").startswith("https://"):
                available, reason = False, "The site isn't served over HTTPS yet."
            elif d["types"] and project.project_type not in d["types"]:
                available, reason = False, f"For {', '.join(d['types'])} projects."
        out.append({
            "key": key, "name": d["name"], "category": d["category"], "purpose": d["purpose"], "available": available, "reason": reason,
            "interval": d["interval"], "min_interval": d["min_interval"], "telemetry": bool(d.get("telemetry")),
            "fields": [{k: v for k, v in f.items()} for f in d["fields"]],
        })
    return out


def recent_latencies(session, component_id: str) -> list[int]:
    from sqlmodel import select

    from app.maintenance.models import MaintCheck

    since = utcnow() - timedelta(hours=24)
    rows = session.exec(select(MaintCheck.latency_ms).where(MaintCheck.component_id == component_id, MaintCheck.ok == True, MaintCheck.checked_at >= since)).all()  # noqa: E712
    return [r for r in rows if r]


Check = Callable[..., Outcome]
__all__ = ["REGISTRY", "Outcome", "ConfigError", "validate_config", "public_registry", "finding", "Any"]


# More components register themselves: heartbeat, content change, DNS, ports,
# domain expiry · database, infrastructure, dependencies · API usage & cost.
from app.maintenance import extra_components  # noqa: E402,F401
from app.maintenance import ops_components  # noqa: E402,F401
from app.maintenance import usage  # noqa: E402,F401
