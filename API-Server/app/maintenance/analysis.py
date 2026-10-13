# app/maintenance/analysis.py
#
# Website & application analysis → a maintenance blueprint.
#
# Reads only what's public (the homepage, a few same-site pages, robots.txt,
# sitemap.xml — through netguard) plus what Deployer.io already knows about
# apps it deployed. Every finding says how it is known:
#
#   confirmed   seen directly (a header, a script URL, a page that answered)
#   inferred    a reasonable conclusion from what was seen (e.g. "e-commerce"
#               because there is a cart and a Shopify script)
#   unknown     things a public scan can't see (private APIs, the database,
#               backend errors) — listed so nobody mistakes silence for health
#
# The blueprint classifies the project, recommends components (with the reason
# and whether each is already installed), and seeds the dashboard layout.

from __future__ import annotations

import re
from collections import Counter
from html.parser import HTMLParser
from typing import Optional
from urllib.parse import urljoin, urlsplit

from sqlmodel import select

from app.maintenance import netguard
from app.maintenance.models import MaintAnalysis, MaintComponent, iso, utcnow
from app.maintenance.service import log_activity, session

SIGNATURES = [
    # (id, label, kind, regex over html/headers)
    ("shopify", "Shopify", "platform", r"cdn\.shopify\.com|Shopify\.theme|x-shopid"),
    ("woocommerce", "WooCommerce", "platform", r"wp-content/plugins/woocommerce|woocommerce-"),
    ("wordpress", "WordPress", "platform", r"wp-content/|wp-includes/|<meta[^>]+generator[^>]+WordPress"),
    ("wix", "Wix", "platform", r"static\.wixstatic\.com|x-wix-request-id"),
    ("squarespace", "Squarespace", "platform", r"static1\.squarespace\.com"),
    ("webflow", "Webflow", "platform", r"webflow\.(js|css)|data-wf-page"),
    ("nextjs", "Next.js", "framework", r"__NEXT_DATA__|/_next/static/"),
    ("nuxt", "Nuxt", "framework", r"__NUXT__|/_nuxt/"),
    ("gatsby", "Gatsby", "framework", r"___gatsby"),
    ("react", "React", "framework", r"data-reactroot|react(-dom)?(\.production)?(\.min)?\.js"),
    ("vue", "Vue", "framework", r"data-v-[0-9a-f]{6,}|vue(\.runtime)?(\.global)?(\.prod)?\.js"),
    ("angular", "Angular", "framework", r"ng-version="),
    ("vite", "Vite build", "framework", r"/assets/index-[\w-]+\.js"),
    ("stripe", "Stripe", "payments", r"js\.stripe\.com"),
    ("paypal", "PayPal", "payments", r"paypal\.com/sdk|paypalobjects"),
    ("razorpay", "Razorpay", "payments", r"checkout\.razorpay\.com"),
    ("ga", "Google Analytics", "analytics", r"googletagmanager\.com|google-analytics\.com"),
    ("cloudflare", "Cloudflare", "cdn", r"cf-ray|server: cloudflare"),
    ("vercel", "Vercel", "hosting", r"x-vercel-id|server: vercel"),
    ("netlify", "Netlify", "hosting", r"x-nf-request-id|server: netlify"),
    ("sitehost", "Deployer.io", "hosting", r"x-aakaar"),
]
COMMERCE_WORDS = re.compile(r"\b(add to cart|add-to-cart|checkout|shopping cart|your cart|buy now)\b", re.I)


class _Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links, self.scripts, self.forms, self.inputs, self.title, self._t = [], [], 0, [], "", False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "a" and a.get("href"):
            self.links.append(a["href"])
        elif tag == "script" and a.get("src"):
            self.scripts.append(a["src"])
        elif tag == "form":
            self.forms += 1
        elif tag == "input":
            self.inputs.append((a.get("type") or "text").lower())
        elif tag == "title":
            self._t = True

    def handle_endtag(self, tag):
        if tag == "title":
            self._t = False

    def handle_data(self, data):
        if self._t:
            self.title += data


def _f(text, how, evidence=""):
    return {"text": text, "how": how, "evidence": evidence[:200]}


def analyze(project, actor: str = "system") -> dict:
    if not project.url:
        from app.maintenance.service import MaintError

        raise MaintError("NO_URL", "Add the website address first.")
    home = netguard.fetch(project.url, timeout=15)
    facts, inferred, unknown, techs = [], [], [], {}
    if not home.ok_transport or not home.status:
        result = {"ok": False, "error": home.error or "No response", "analyzed_at": iso(utcnow()), "url": project.url}
        _save(project.id, result, actor)
        return result
    html = home.text()
    blob = (html + "\n" + "\n".join(f"{k}: {v}" for k, v in home.headers.items())).lower()
    page = _Page()
    try:
        page.feed(html)
    except Exception:  # noqa: BLE001 — broken HTML is still analysable
        pass
    https = (home.final_url or project.url).startswith("https://")
    facts.append(_f(f"The site answers HTTP {home.status} in {home.ms} ms", "confirmed", home.final_url or project.url))
    facts.append(_f("Served over HTTPS" if https else "Served over plain HTTP (no HTTPS)", "confirmed"))
    if page.title.strip():
        facts.append(_f(f"Title: “{page.title.strip()[:80]}”", "confirmed"))
    for sid, label, kind, rx in SIGNATURES:
        m = re.search(rx, blob, re.I)
        if m:
            techs[sid] = {"label": label, "kind": kind, "how": "confirmed", "evidence": m.group(0)[:80]}
    if project.source == "deployer":
        techs.setdefault("sitehost", {"label": "Deployer.io", "kind": "hosting", "how": "confirmed", "evidence": "deployed through Deployer.io"})
    host = urlsplit(home.final_url or project.url).hostname or ""
    internal = []
    for href in page.links:
        u = urljoin(home.final_url or project.url, href)
        p = urlsplit(u)
        if p.hostname == host and p.scheme in ("http", "https") and not re.search(r"\.(png|jpe?g|gif|svg|webp|pdf|zip|css|js)$", p.path, re.I):
            path = p.path or "/"
            if path not in internal and path != "/":
                internal.append(path)
    commerce_hits = Counter(m.group(0).lower() for m in COMMERCE_WORDS.finditer(html))
    cart_paths = [p for p in internal if re.search(r"/(cart|checkout|basket|shop|products?|collections)\b", p, re.I)]
    login = any(t == "password" for t in page.inputs) or any(re.search(r"/(login|signin|sign-in|account)\b", p, re.I) for p in internal)
    api_hint = bool(re.search(r"""["'](/api/|https?://api\.)""", html))
    checked = []
    for path in (cart_paths[:2] + [p for p in internal if p not in cart_paths][:3]):
        f = netguard.fetch(urljoin(project.url + "/", path.lstrip("/")), timeout=10, max_bytes=256 * 1024)
        checked.append({"path": path, "status": f.status, "ms": f.ms, "error": f.error_kind})
    broken = [c for c in checked if not c["status"] or c["status"] >= 400]
    robots = netguard.fetch(urljoin(project.url + "/", "robots.txt"), timeout=8, max_bytes=64 * 1024)
    sitemap = netguard.fetch(urljoin(project.url + "/", "sitemap.xml"), timeout=8, max_bytes=512 * 1024)
    if sitemap.status == 200 and "<urlset" in sitemap.text(2000).lower():
        facts.append(_f(f"sitemap.xml lists {sitemap.text().lower().count('<loc>')} URLs", "confirmed"))
    if robots.status == 200:
        facts.append(_f("robots.txt is present", "confirmed"))
    facts.append(_f(f"{len(internal)} same-site links on the homepage; {len(checked)} checked, {len(broken)} broken", "confirmed", ", ".join(c['path'] for c in broken[:5])))
    if page.forms:
        facts.append(_f(f"{page.forms} form{'s' if page.forms != 1 else ''} on the homepage", "confirmed"))
    for t in techs.values():
        facts.append(_f(f"{t['label']} ({t['kind']})", t["how"], t["evidence"]))

    # classify
    scores = Counter()
    if "shopify" in techs or "woocommerce" in techs:
        scores["ecommerce"] += 3
    if cart_paths:
        scores["ecommerce"] += 2
    if sum(commerce_hits.values()) >= 2:
        scores["ecommerce"] += 1
    if any(t["kind"] == "payments" for t in techs.values()):
        scores["ecommerce"] += 1
        scores["saas"] += 1
    if login:
        scores["saas"] += 2
    if api_hint:
        scores["saas"] += 1
        scores["fullstack"] += 1
    if "wordpress" in techs and "woocommerce" not in techs:
        scores["business"] += 2
    if page.forms and not login:
        scores["business"] += 1
    kind, score = (scores.most_common(1)[0] if scores else ("business", 0))
    confidence = "high" if score >= 4 else "medium" if score >= 2 else "low"
    label = {"ecommerce": "an e-commerce store", "saas": "a SaaS / web app", "business": "a business website", "fullstack": "a full-stack application"}.get(kind, kind)
    inferred.append(_f(f"Looks like {label} ({confidence} confidence)", "inferred",
                       "; ".join(f"{k}: {v}" for k, v in scores.most_common())))
    if login:
        inferred.append(_f("Has user accounts (a login form or account pages)", "inferred"))
    if api_hint:
        inferred.append(_f("Calls a backend API from the browser", "inferred"))
    if cart_paths:
        inferred.append(_f(f"Store pages: {', '.join(cart_paths[:4])}", "inferred"))
    unknown += [
        _f("Backend errors and logs — need application telemetry or log access", "unknown"),
        _f("Database health — needs database health reports from your app (Database monitoring)", "unknown"),
        _f("Server load (CPU, memory, disk) — needs server metrics (Infrastructure metrics)", "unknown"),
        _f("Private APIs and their usage — need usage events or provider keys (API usage & cost)", "unknown"),
        _f("Vulnerable packages — need your lockfile (Dependency vulnerabilities)", "unknown"),
    ]
    if kind == "ecommerce":
        unknown.append(_f("Stock levels and order failures — need a store connection (Shopify / WooCommerce / your API)", "unknown"))

    with session() as s:
        installed = {c.kind for c in s.exec(select(MaintComponent).where(MaintComponent.project_id == project.id)).all()}
    recs = []

    def rec(key, why, priority="recommended", config=None):
        from app.maintenance.components import REGISTRY

        recs.append({"key": key, "name": REGISTRY.get(key, {}).get("name", key), "why": why, "priority": priority, "installed": key in installed, "config": config or {}})

    rec("uptime", "Every live site: know first when it's down.", "essential", {"routes": ["/"] + cart_paths[:2] + ([c["path"] for c in checked if c["status"] and c["status"] < 400][:2])})
    if https:
        rec("ssl", "HTTPS certificate expiry and trust.", "essential")
    rec("domain_expiry", "Don't lose the domain to a missed renewal.")
    rec("performance", "Catch slowdowns against your own baseline.")
    rec("security", "Passive check of security headers and cookies.")
    rec("frontend", "Real visitors' JavaScript errors and Core Web Vitals.", "recommended" if techs.keys() & {"nextjs", "react", "vue", "nuxt", "angular", "vite", "gatsby"} else "optional")
    if api_hint or login or kind in ("saas", "fullstack"):
        rec("api", "Your backend endpoints: status, latency, response shape.", "essential" if kind in ("saas", "fullstack") else "recommended")
        rec("api_usage", "Requests, errors, 429s and spend across the APIs you call (incl. AI providers).")
    if kind == "ecommerce":
        rec("commerce", "Low stock, out-of-stock, missing prices, checkout failures.", "essential")
        rec("content", "Store pages changing unexpectedly (defacement, broken CMS edits).", "optional", {"path": cart_paths[0] if cart_paths else "/"})
    if project.source == "deployer":
        rec("deployment", "Failed releases and regressions after a release — with rollback.", "essential")
    if project.source != "deployer" or api_hint or login or kind in ("saas", "fullstack", "ecommerce"):
        rec("database", "Your app reports database latency, pool use and storage — outages often start there.", "recommended" if kind in ("saas", "fullstack", "ecommerce") else "optional")
    if project.source != "deployer":
        rec("infrastructure", "CPU, memory and disk of the servers you run (Deployer.io-hosted apps don't need it).", "optional")
    rec("dependencies", "Known vulnerabilities in your packages (from your lockfile).", "recommended" if techs.keys() & {"nextjs", "react", "vue", "nuxt", "angular", "vite", "gatsby", "wordpress"} else "optional")
    rec("heartbeat", "If you run scheduled jobs (emails, backups, syncs), know when they stop.", "optional")
    result = {
        "ok": True, "analyzed_at": iso(utcnow()), "url": home.final_url or project.url,
        "classification": {"type": kind, "confidence": confidence, "scores": dict(scores)},
        "technologies": list(techs.values()), "pages_checked": checked, "broken_pages": broken,
        "confirmed": facts, "inferred": inferred, "unknown": unknown, "recommendations": recs,
    }
    _save(project.id, result, actor)
    log_activity(project.id, "analysis", f"Website analysed: {kind} ({confidence} confidence), {len(recs)} components recommended", actor)
    return result


def _save(project_id: str, result: dict, actor: str) -> None:
    with session() as s:
        s.add(MaintAnalysis(project_id=project_id, result=result, created_by=actor))
        s.commit()


def latest(project_id: str) -> Optional[dict]:
    with session() as s:
        row = s.exec(select(MaintAnalysis).where(MaintAnalysis.project_id == project_id).order_by(MaintAnalysis.created_at.desc())).first()  # type: ignore[attr-defined]
        if not row:
            return None
        res = dict(row.result)
        installed = {c.kind for c in s.exec(select(MaintComponent).where(MaintComponent.project_id == project_id)).all()}
    for r in res.get("recommendations", []):
        r["installed"] = r["key"] in installed
    return res
