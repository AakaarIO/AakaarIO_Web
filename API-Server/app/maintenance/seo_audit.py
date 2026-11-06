# app/maintenance/seo_audit.py
#
# The static SEO audit: a bounded crawl of a site's public pages and the
# checks run on what came back. Pure — it takes a fetch function (netguard's
# in production) and returns pages, site facts and findings; seo.py stores
# them, compares them with the baseline and schedules runs.
#
#   crawl    from the start page and the sitemap, same host only, inside the
#            configured path scope, honouring robots.txt, up to max_pages /
#            max_depth and an overall deadline — every limit enforced here
#   checks   titles, descriptions, headings, canonicals, robots / noindex,
#            sitemap, redirects, broken links, image alt text, Open Graph,
#            structured data, lang, viewport, response time, page weight,
#            client-side rendering, mixed content, HTTPS
#   evidence every finding carries what was seen (values, counts, URLs) and
#            how it's known: confirmed (seen directly) or inferred
#   Miso     DIAGNOSIS gives each rule a root cause, impact, fix and
#            confidence — read-only advice; nothing here changes the site
#
# Not visible to a public crawl (listed in every report as unavailable):
# rankings, clicks and impressions (Search Console), pages behind sign-in,
# content only rendered by JavaScript, and the repository / build output.

from __future__ import annotations

import json
import re
import time
from html.parser import HTMLParser
from typing import Callable, Optional
from urllib.parse import urldefrag, urljoin, urlsplit

PAGE_BYTES = 1536 * 1024
SITEMAP_BYTES = 2 * 1024 * 1024
MAX_SITEMAP_URLS = 5000
SLOW_MS, VERY_SLOW_MS = 1500, 3000
HEAVY_BYTES = 1024 * 1024
UA_TOKEN = "aakaario-maintenance"
SKIP_EXT = re.compile(r"\.(png|jpe?g|gif|svg|webp|avif|ico|pdf|zip|gz|mp4|webm|mp3|woff2?|ttf|css|js|json|xml|txt)$", re.I)

UNAVAILABLE = [
    "Rankings, clicks, impressions and CTR — need an authorised Google Search Console connection.",
    "Pages behind sign-in — the audit only reads public pages.",
    "Content that only appears after JavaScript runs — pages are read as served (no headless browser).",
    "The repository and build output — not inspected by this audit.",
]

# rule → category, default severity, Miso's diagnosis (root cause · impact · fix · confidence)
DIAGNOSIS = {
    "http.error": ("links", "warning", "The page answered with an error status or didn't answer.", "Search engines drop pages that keep failing, and visitors land on an error.", "Restore the page, or redirect it (301) to its replacement and update links that point to it.", "high"),
    "http.redirect_chain": ("links", "info", "The URL passes through several redirects before the final page.", "Each hop slows crawling and dilutes signals passed through links.", "Point links and the sitemap at the final URL, and collapse the chain into one 301.", "high"),
    "meta.title_missing": ("metadata", "warning", "The page has no <title>.", "Search results show a guessed title, which usually lowers clicks.", "Add a unique, descriptive <title> of about 30–60 characters.", "high"),
    "meta.title_length": ("metadata", "info", "The title is outside the 10–60 character range search results display well.", "Long titles are cut off; very short ones say little about the page.", "Rewrite the title to roughly 30–60 characters, leading with what the page is about.", "medium"),
    "meta.title_duplicate": ("metadata", "warning", "Several pages share the same <title>.", "Search engines may treat them as duplicates and pick one to show.", "Give each page a title that describes its own content.", "high"),
    "meta.description_missing": ("metadata", "warning", "The page has no meta description.", "Search engines write their own snippet, which may not sell the page.", "Add a meta description of about 70–160 characters summarising the page.", "high"),
    "meta.description_length": ("metadata", "info", "The meta description is outside the 50–160 character range.", "Long descriptions are truncated; very short ones underuse the snippet.", "Rewrite it to about 70–160 characters.", "medium"),
    "meta.description_duplicate": ("metadata", "info", "Several pages share the same meta description.", "Identical snippets make results harder to tell apart.", "Write a description specific to each page.", "high"),
    "headings.h1_missing": ("content", "warning", "The page has no <h1> heading.", "The main topic of the page is less clear to search engines and screen readers.", "Add one <h1> that states the page's main topic.", "high"),
    "headings.h1_multiple": ("content", "info", "The page has more than one <h1>.", "The page's main topic is ambiguous.", "Keep one <h1>; use <h2>–<h6> for sections.", "medium"),
    "headings.skipped_level": ("content", "info", "Heading levels jump (for example <h2> straight to <h4>).", "The outline of the page is harder to follow for assistive tech and crawlers.", "Use heading levels in order without skipping.", "medium"),
    "canonical.missing": ("indexability", "info", "The page doesn't declare a canonical URL.", "If the page is reachable at several URLs, search engines pick the canonical themselves.", "Add <link rel=\"canonical\"> pointing to the preferred URL of the page.", "medium"),
    "canonical.multiple": ("indexability", "warning", "The page declares more than one canonical URL.", "Conflicting canonicals are usually ignored altogether.", "Keep exactly one <link rel=\"canonical\">.", "high"),
    "canonical.other_host": ("indexability", "warning", "The canonical URL points to a different host.", "Search engines may index the other host instead of this page.", "Point the canonical at this site's own URL unless the duplication is intentional.", "high"),
    "canonical.to_error": ("indexability", "warning", "The canonical URL answers with an error.", "A broken canonical can drop the page from results.", "Point the canonical at a URL that answers 200.", "high"),
    "index.noindex": ("indexability", "warning", "The page tells search engines not to index it (meta robots or X-Robots-Tag).", "The page won't appear in search results.", "Remove noindex if the page should be found; keep it only for pages that must stay out of search.", "high"),
    "index.noindex_in_sitemap": ("sitemap", "warning", "A page listed in the sitemap is marked noindex.", "Contradictory signals: the sitemap asks for indexing, the page refuses it.", "Either remove noindex or remove the URL from the sitemap.", "high"),
    "sitemap.url_error": ("sitemap", "warning", "A URL in the sitemap answers with an error or a redirect.", "Search engines waste crawl effort and may trust the sitemap less.", "List only final, working URLs in the sitemap.", "high"),
    "sitemap.missing": ("sitemap", "warning", "No sitemap was found (robots.txt Sitemap line or /sitemap.xml).", "Search engines have to discover every page through links alone.", "Publish /sitemap.xml listing the site's indexable pages and reference it from robots.txt.", "high"),
    "sitemap.invalid": ("sitemap", "warning", "The sitemap couldn't be read as a sitemap.", "Search engines will ignore it.", "Serve valid XML with <urlset> (or <sitemapindex>) and <loc> entries.", "high"),
    "robots.missing": ("indexability", "info", "There's no robots.txt.", "Everything is crawlable (usually fine), but there's nowhere to point crawlers to the sitemap.", "Add robots.txt with a Sitemap: line.", "medium"),
    "robots.blocks_all": ("indexability", "critical", "robots.txt disallows the whole site for all crawlers.", "Search engines won't crawl any page.", "Remove \"Disallow: /\" for User-agent: * unless the site must stay out of search.", "high"),
    "robots.no_sitemap": ("sitemap", "info", "robots.txt doesn't reference a sitemap.", "Crawlers may not find the sitemap.", "Add a \"Sitemap: https://…/sitemap.xml\" line to robots.txt.", "medium"),
    "links.broken": ("links", "warning", "The page links to pages that answer with an error.", "Visitors hit dead ends and crawlers waste effort.", "Fix or remove the broken links, or redirect the targets.", "high"),
    "images.alt_missing": ("content", "warning", "Images on the page have no alt text.", "Search engines and screen readers can't tell what the images show.", "Add short, descriptive alt text (alt=\"\" for purely decorative images).", "high"),
    "social.og_missing": ("social", "info", "Open Graph tags are missing or incomplete.", "Links shared on social apps show without a proper title, description or image.", "Add og:title, og:description and og:image (and twitter:card).", "high"),
    "schema.invalid": ("structured_data", "warning", "A JSON-LD structured-data block isn't valid JSON.", "Search engines ignore the block, so rich results can't use it.", "Fix the JSON syntax in the <script type=\"application/ld+json\"> block.", "high"),
    "schema.none": ("structured_data", "info", "No structured data (JSON-LD) was found on the audited pages.", "The site isn't eligible for rich results that need structured data.", "Add schema.org JSON-LD that matches the content (Organization, Product, Article …).", "medium"),
    "lang.missing": ("content", "info", "The <html> element has no lang attribute.", "Search engines and screen readers have to guess the language.", "Set <html lang=\"…\"> to the page's language.", "high"),
    "mobile.viewport_missing": ("mobile", "warning", "The page has no viewport meta tag.", "Phones render it as a zoomed-out desktop page; mobile-first indexing sees a poor mobile page.", "Add <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">.", "high"),
    "perf.slow": ("performance", "warning", "The server took long to return the page.", "Slow responses hurt user experience and can reduce how much of the site gets crawled.", "Cache the page or speed up the server work behind it.", "medium"),
    "perf.heavy_html": ("performance", "info", "The HTML document itself is very large.", "Large documents load and parse slowly, especially on phones.", "Trim inline data and markup; load secondary content separately.", "medium"),
    "render.client_side": ("indexability", "warning", "The page's HTML has almost no text and loads scripts — it's probably rendered in the browser.", "Crawlers that don't run JavaScript see an almost empty page.", "Render the main content on the server (SSR) or at build time (SSG).", "medium"),
    "security.mixed_content": ("security", "warning", "The HTTPS page loads resources over plain HTTP.", "Browsers block or warn about them, which can break the page.", "Load every resource over https://.", "high"),
    "https.missing": ("security", "warning", "The site is served over plain HTTP.", "Browsers mark the site as not secure; HTTPS is a ranking signal.", "Serve the site over HTTPS and redirect HTTP to it.", "high"),
    "https.no_redirect": ("security", "warning", "The http:// address doesn't redirect to https://.", "Two versions of the site can be indexed, and visitors may stay on the insecure one.", "Redirect every http:// request to https:// with a 301.", "high"),
}


def diagnosis(rule: str) -> dict:
    cat, _, cause, impact, fix, conf = DIAGNOSIS[rule]
    return {"agent": "miso", "root_cause": cause, "impact": impact, "fix": fix, "confidence": conf, "category": cat}


def _finding(rule: str, title: str, url: str = "", evidence: Optional[dict] = None, severity: Optional[str] = None, how: str = "confirmed") -> dict:
    cat, sev = DIAGNOSIS[rule][0], DIAGNOSIS[rule][1]
    return {"rule": rule, "category": cat, "severity": severity or sev, "title": title, "url": url, "evidence": evidence or {}, "how": how}


# ── parsing ─────────────────────────────────────────────────────────────────
class PageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title, self.lang = None, None
        self.metas: dict = {}
        self.canonicals, self.links, self.images, self.scripts, self.http_resources = [], [], [], [], []
        self.headings: list = []
        self.jsonld: list = []
        self._in = None
        self._buf: list = []
        self._text: list = []
        self._skip = 0

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "html" and a.get("lang"):
            self.lang = a["lang"]
        elif tag == "title" and self.title is None:
            self._in, self._buf = "title", []
        elif tag == "meta":
            key = (a.get("name") or a.get("property") or a.get("http-equiv") or "").lower()
            if key:
                self.metas.setdefault(key, a.get("content", ""))
        elif tag == "link":
            rel = a.get("rel", "").lower().split()
            if "canonical" in rel:
                self.canonicals.append(a.get("href", ""))
            if a.get("href", "").startswith("http://") and ("stylesheet" in rel or "preload" in rel or "icon" in rel):
                self.http_resources.append(a["href"])
        elif tag == "a" and a.get("href"):
            self.links.append({"href": a["href"], "nofollow": "nofollow" in a.get("rel", "").lower()})
        elif tag == "img":
            self.images.append({"src": a.get("src", "")[:200], "alt": "alt" in a, "alt_text": a.get("alt")})
            if a.get("src", "").startswith("http://"):
                self.http_resources.append(a["src"])
        elif tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self._in, self._buf = tag, []
        elif tag == "script":
            self._skip += 1
            if a.get("type", "").lower() == "application/ld+json":
                self._in, self._buf = "jsonld", []
            if a.get("src"):
                self.scripts.append(a["src"])
                if a["src"].startswith("http://"):
                    self.http_resources.append(a["src"])
        elif tag in ("style", "noscript", "template"):
            self._skip += 1
        elif tag in ("iframe", "source", "video", "audio") and a.get("src", "").startswith("http://"):
            self.http_resources.append(a["src"])

    def handle_endtag(self, tag):
        if self._in == tag or (self._in == "jsonld" and tag == "script"):
            text = "".join(self._buf).strip()
            if self._in == "title":
                self.title = re.sub(r"\s+", " ", text)
            elif self._in == "jsonld":
                self.jsonld.append(text)
            else:
                self.headings.append((int(self._in[1]), re.sub(r"\s+", " ", text)[:120]))
            self._in = None
        if tag in ("script", "style", "noscript", "template") and self._skip:
            self._skip -= 1

    def handle_data(self, data):
        if self._in:
            self._buf.append(data)
        if not self._skip:
            self._text.append(data)

    @property
    def words(self) -> int:
        return len(re.findall(r"\w{2,}", " ".join(self._text)))


def parse_robots(text: str) -> dict:
    """{'rules': [(allow, prefix)] for our agent or *, 'sitemaps': [...], 'blocks_all': bool}"""
    groups, current, agents_open = {}, [], False
    sitemaps = []
    for raw in text.splitlines():
        line = raw.split("#", 1)[0].strip()
        if ":" not in line:
            continue
        key, val = (x.strip() for x in line.split(":", 1))
        key = key.lower()
        if key == "sitemap" and val:
            sitemaps.append(val)
            continue
        if key == "user-agent":
            if not agents_open:
                current = []
            current.append(val.lower())
            agents_open = True
            for ag in current:
                groups.setdefault(ag, [])
            continue
        agents_open = False
        if key in ("allow", "disallow"):
            for ag in current:
                groups.setdefault(ag, []).append((key == "allow", val))
    mine = next((g for ag, g in groups.items() if ag != "*" and ag in UA_TOKEN), None)
    rules = mine if mine is not None else groups.get("*", [])
    blocks_all = any(not allow and prefix == "/" for allow, prefix in groups.get("*", [])) and not any(allow and prefix in ("/", "") for allow, prefix in groups.get("*", []))
    return {"rules": rules, "sitemaps": sitemaps, "blocks_all": blocks_all}


MAX_ROBOTS_RULE = 1000  # longer rules are ignored


def _glob(pattern: str, text: str) -> bool:
    """Whole-text match where `*` means any characters. Linear-ish and never backtracks
    exponentially (a regex built from a site's robots.txt could hang the worker)."""
    p = t = 0
    star, mark = -1, 0
    while t < len(text):
        if p < len(pattern) and pattern[p] == "*":
            star, mark = p, t
            p += 1
        elif p < len(pattern) and pattern[p] == text[t]:
            p += 1
            t += 1
        elif star != -1:
            p = star + 1
            mark += 1
            t = mark
        else:
            return False
    while p < len(pattern) and pattern[p] == "*":
        p += 1
    return p == len(pattern)


def robots_allows(rules: list, path: str) -> bool:
    best, allowed = -1, True
    for allow, prefix in rules:
        if not prefix or len(prefix) > MAX_ROBOTS_RULE:
            continue
        # a rule matches the start of the path; a trailing `$` means "ends here"
        pat = prefix[:-1] if prefix.endswith("$") else prefix + "*"
        if _glob(pat, path) and len(prefix) > best:
            best, allowed = len(prefix), allow
    return allowed


def parse_sitemap(text: str) -> tuple[Optional[str], list]:
    """('urlset' | 'sitemapindex' | None, locs)"""
    head = text[:4000].lower()
    kind = "sitemapindex" if "<sitemapindex" in head else "urlset" if "<urlset" in head else None
    locs = [re.sub(r"\s+", "", m) for m in re.findall(r"<loc>\s*(.*?)\s*</loc>", text, re.I | re.S)]
    return kind, [x.replace("&amp;", "&") for x in locs[:MAX_SITEMAP_URLS]]


# ── the crawl ───────────────────────────────────────────────────────────────
def _norm(url: str) -> str:
    u, _ = urldefrag(url)
    p = urlsplit(u)
    path = p.path or "/"
    return f"{p.scheme}://{(p.hostname or '').lower()}{':' + str(p.port) if p.port else ''}{path}" + (f"?{p.query}" if p.query else "")


def in_scope(path: str, include: list, exclude: list) -> bool:
    if any(path.startswith(x) for x in exclude if x):
        return False
    return not include or any(path.startswith(x) for x in include if x)


def run(base_url: str, cfg: dict, fetch: Callable, now: Callable = time.monotonic) -> dict:
    """Crawl and check. cfg: start_path, include_paths, exclude_paths, max_pages, max_depth, timeout_s, respect_robots."""
    started = now()
    deadline = started + max(10, int(cfg.get("timeout_s") or 120))
    root = urlsplit(base_url)
    origin = f"{root.scheme}://{root.netloc}"
    host = (root.hostname or "").lower()
    cost = {"requests": 0, "bytes": 0}
    findings: list = []
    site: dict = {"origin": origin, "https": root.scheme == "https", "stopped": None, "robots": None, "sitemap": None}

    def get(url, max_bytes=PAGE_BYTES, timeout=10.0):
        cost["requests"] += 1
        f = fetch(url, timeout=min(timeout, max(1.0, deadline - now())), max_bytes=max_bytes)
        cost["bytes"] += len(f.body or b"")
        return f

    # robots.txt
    robots = {"rules": [], "sitemaps": [], "blocks_all": False}
    r = get(origin + "/robots.txt", 128 * 1024, 8)
    if r.status == 200 and "html" not in (r.headers.get("content-type") or ""):
        robots = parse_robots(r.text())
        site["robots"] = {"present": True, "sitemaps": robots["sitemaps"], "blocks_all": robots["blocks_all"], "rules": len(robots["rules"])}
        if robots["blocks_all"]:
            findings.append(_finding("robots.blocks_all", "robots.txt blocks the whole site for all crawlers", origin + "/robots.txt", {"rule": "User-agent: * / Disallow: /"}))
        if not robots["sitemaps"]:
            findings.append(_finding("robots.no_sitemap", "robots.txt doesn't reference a sitemap", origin + "/robots.txt"))
    else:
        site["robots"] = {"present": False, "status": r.status, "error": r.error_kind}
        findings.append(_finding("robots.missing", "No robots.txt", origin + "/robots.txt", {"status": r.status, "error": r.error}))

    # sitemap (robots-declared first, then /sitemap.xml; one level of sitemap index)
    sitemap_urls: list = []
    candidates = [u for u in robots["sitemaps"] if urlsplit(u).hostname and urlsplit(u).hostname.lower() == host] or [origin + "/sitemap.xml"]
    sm_found = None
    for sm in candidates[:3]:
        f = get(sm, SITEMAP_BYTES, 10)
        if f.status != 200:
            continue
        kind, locs = parse_sitemap(f.text())
        if kind is None:
            findings.append(_finding("sitemap.invalid", "The sitemap isn't a valid sitemap", sm, {"content_type": f.headers.get("content-type"), "starts_with": f.text(120)}))
            sm_found = sm
            continue
        sm_found = sm
        if kind == "sitemapindex":
            for child in locs[:5]:
                if now() > deadline:
                    break
                cf = get(child, SITEMAP_BYTES, 10)
                if cf.status == 200:
                    sitemap_urls += parse_sitemap(cf.text())[1]
        else:
            sitemap_urls += locs
    sitemap_urls = [u for u in dict.fromkeys(sitemap_urls) if (urlsplit(u).hostname or "").lower() == host]
    site["sitemap"] = {"url": sm_found, "urls": len(sitemap_urls)} if sm_found else None
    if not sm_found:
        findings.append(_finding("sitemap.missing", "No sitemap found", origin + "/sitemap.xml", {"tried": candidates[:3]}))
    in_sitemap = {_norm(u) for u in sitemap_urls}

    # BFS
    include, exclude = cfg.get("include_paths") or [], cfg.get("exclude_paths") or []
    max_pages, max_depth = max(1, int(cfg.get("max_pages") or 25)), max(0, int(cfg.get("max_depth") or 3))
    start = _norm(urljoin(origin + "/", (cfg.get("start_path") or "/").lstrip("/")))
    queue = [(start, 0, None)] + [(_norm(u), 1, "sitemap") for u in sitemap_urls]
    seen, pages, blocked, out_of_scope = set(), [], [], 0
    by_url: dict = {}
    inbound: dict = {}  # target → [source pages]
    while queue and len(pages) < max_pages:
        if now() > deadline:
            site["stopped"] = "time limit"
            break
        url, depth, via = queue.pop(0)
        if url in seen:
            continue
        seen.add(url)
        path = urlsplit(url).path or "/"
        if not in_scope(path, include, exclude) and url != start:
            out_of_scope += 1
            continue
        if cfg.get("respect_robots", True) and not robots_allows(robots["rules"], path):
            blocked.append(url)
            continue
        f = get(url)
        page = {"url": url, "status": f.status, "ms": f.ms, "final_url": _norm(f.final_url) if f.final_url else None, "redirects": f.redirects,
                "error": f.error, "error_kind": f.error_kind, "bytes": len(f.body or b""), "in_sitemap": url in in_sitemap, "depth": depth, "via": via,
                "x_robots": f.headers.get("x-robots-tag", ""), "content_type": (f.headers.get("content-type") or "").split(";")[0]}
        pages.append(page)
        by_url[url] = page
        if f.final_url and _norm(f.final_url) != url:
            by_url.setdefault(_norm(f.final_url), page)
        if f.status and f.status < 400 and "html" in page["content_type"]:
            p = PageParser()
            try:
                p.feed(f.text())
            except Exception:  # noqa: BLE001 — broken HTML is still auditable
                pass
            page["parsed"] = p
            if depth < max_depth:
                for ln in p.links:
                    tgt = urljoin(f.final_url or url, ln["href"])
                    tp = urlsplit(tgt)
                    if tp.scheme not in ("http", "https") or (tp.hostname or "").lower() != host or SKIP_EXT.search(tp.path or ""):
                        continue
                    n = _norm(tgt)
                    inbound.setdefault(n, [])
                    if url not in inbound[n]:
                        inbound[n].append(url)
                    if n not in seen:
                        queue.append((n, depth + 1, url))
    if queue and len(pages) >= max_pages and not site["stopped"]:
        site["stopped"] = f"page limit ({max_pages})"

    # per-page checks
    titles, descs, any_schema = {}, {}, False
    for pg in pages:
        url = pg["url"]
        is_start = url == start
        if not pg["status"] or pg["status"] >= 400:
            findings.append(_finding("http.error", f"Page answered {pg['status'] or pg['error_kind'] or 'no response'}", url,
                                     {"status": pg["status"], "error": pg["error"], "linked_from": inbound.get(url, [])[:5], "in_sitemap": pg["in_sitemap"]},
                                     "critical" if is_start else "warning"))
            if pg["in_sitemap"]:
                findings.append(_finding("sitemap.url_error", f"Sitemap lists a URL that answers {pg['status'] or 'nothing'}", url, {"status": pg["status"]}))
            continue
        if len(pg["redirects"]) > 1:
            findings.append(_finding("http.redirect_chain", f"{len(pg['redirects'])} redirects before the page", url, {"hops": pg["redirects"]}))
        if pg["in_sitemap"] and pg["redirects"]:
            findings.append(_finding("sitemap.url_error", "Sitemap lists a URL that redirects", url, {"redirects_to": pg["redirects"][-1]["to"]}))
        if pg["ms"] > SLOW_MS:
            findings.append(_finding("perf.slow", f"Slow response: {pg['ms']} ms", url, {"ms": pg["ms"], "threshold_ms": SLOW_MS}, "warning" if pg["ms"] > VERY_SLOW_MS else "info"))
        if pg["bytes"] > HEAVY_BYTES:
            findings.append(_finding("perf.heavy_html", f"HTML is {pg['bytes'] // 1024} KB", url, {"bytes": pg["bytes"]}))
        p: Optional[PageParser] = pg.get("parsed")
        if not p:
            continue
        meta_robots = (p.metas.get("robots", "") + "," + pg["x_robots"]).lower()
        noindex = "noindex" in meta_robots
        title = (p.title or "").strip()
        desc = (p.metas.get("description") or "").strip()
        h1s = [t for lvl, t in p.headings if lvl == 1]
        canon = [c for c in p.canonicals if c.strip()]
        og = {k: p.metas.get(k) for k in ("og:title", "og:description", "og:image", "twitter:card")}
        pg["data"] = {"title": title, "description": desc, "h1": h1s[:3], "headings": len(p.headings), "canonical": canon, "lang": p.lang,
                      "viewport": p.metas.get("viewport"), "robots": meta_robots.strip(","), "noindex": noindex, "words": p.words,
                      "images": len(p.images), "images_no_alt": sum(1 for i in p.images if not i["alt"]), "links": len(p.links),
                      "scripts": len(p.scripts), "og": og, "jsonld": len(p.jsonld)}
        if not title:
            findings.append(_finding("meta.title_missing", "Missing <title>", url))
        else:
            titles.setdefault(title.lower(), []).append(url)
            if not 10 <= len(title) <= 60:
                findings.append(_finding("meta.title_length", f"Title is {len(title)} characters", url, {"title": title, "length": len(title)}))
        if not desc:
            findings.append(_finding("meta.description_missing", "Missing meta description", url))
        else:
            descs.setdefault(desc.lower(), []).append(url)
            if not 50 <= len(desc) <= 160:
                findings.append(_finding("meta.description_length", f"Meta description is {len(desc)} characters", url, {"description": desc[:200], "length": len(desc)}))
        if not h1s:
            findings.append(_finding("headings.h1_missing", "No <h1> heading", url))
        elif len(h1s) > 1:
            findings.append(_finding("headings.h1_multiple", f"{len(h1s)} <h1> headings", url, {"h1": h1s[:5]}))
        levels = [lvl for lvl, _ in p.headings]
        skips = [(a, b) for a, b in zip(levels, levels[1:]) if b > a + 1]
        if skips:
            findings.append(_finding("headings.skipped_level", f"Heading levels skip (h{skips[0][0]} → h{skips[0][1]})", url, {"skips": [f"h{a}→h{b}" for a, b in skips[:5]]}))
        if not canon:
            findings.append(_finding("canonical.missing", "No canonical URL", url))
        elif len(set(canon)) > 1:
            findings.append(_finding("canonical.multiple", f"{len(set(canon))} different canonical URLs", url, {"canonical": canon[:5]}))
        else:
            target = _norm(urljoin(url, canon[0]))
            if (urlsplit(target).hostname or "").lower() != host:
                findings.append(_finding("canonical.other_host", "Canonical points to another host", url, {"canonical": canon[0]}))
            elif target in by_url and (not by_url[target]["status"] or by_url[target]["status"] >= 400):
                findings.append(_finding("canonical.to_error", f"Canonical URL answers {by_url[target]['status']}", url, {"canonical": canon[0], "status": by_url[target]["status"]}))
        if noindex:
            findings.append(_finding("index.noindex", "Page is set to noindex", url, {"meta_robots": p.metas.get("robots"), "x_robots_tag": pg["x_robots"]}, "critical" if is_start else None))
            if pg["in_sitemap"]:
                findings.append(_finding("index.noindex_in_sitemap", "Page in the sitemap is set to noindex", url))
        missing_alt = [i["src"] for i in p.images if not i["alt"]]
        if missing_alt:
            findings.append(_finding("images.alt_missing", f"{len(missing_alt)} of {len(p.images)} images have no alt text", url, {"images": missing_alt[:10]}))
        missing_og = [k for k, v in og.items() if not v]
        if missing_og:
            findings.append(_finding("social.og_missing", f"Missing {', '.join(missing_og)}", url, {"missing": missing_og}))
        bad = []
        for block in p.jsonld:
            try:
                json.loads(block)
                any_schema = True
            except ValueError as e:
                bad.append(str(e)[:120])
        if bad:
            findings.append(_finding("schema.invalid", f"{len(bad)} invalid JSON-LD block{'s' if len(bad) > 1 else ''}", url, {"errors": bad[:3]}))
        if not p.lang:
            findings.append(_finding("lang.missing", "No lang attribute on <html>", url))
        if not p.metas.get("viewport"):
            findings.append(_finding("mobile.viewport_missing", "No viewport meta tag", url))
        if p.words < 30 and p.scripts:
            findings.append(_finding("render.client_side", f"Only {p.words} words in the HTML, {len(p.scripts)} scripts", url, {"words": p.words, "scripts": len(p.scripts)}, how="inferred"))
        if site["https"] and p.http_resources:
            findings.append(_finding("security.mixed_content", f"{len(p.http_resources)} resources over plain HTTP", url, {"resources": p.http_resources[:10]}))
        broken = [t for t in dict.fromkeys(_norm(urljoin(url, ln["href"])) for ln in p.links) if t in by_url and (not by_url[t]["status"] or by_url[t]["status"] >= 400)]
        if broken:
            findings.append(_finding("links.broken", f"{len(broken)} broken internal link{'s' if len(broken) > 1 else ''}", url, {"targets": [{"url": t, "status": by_url[t]["status"]} for t in broken[:10]]}))
    for _, urls in titles.items():
        if len(urls) > 1:
            findings.append(_finding("meta.title_duplicate", f"{len(urls)} pages share the title “{by_url[urls[0]]['data']['title'][:60]}”", urls[0], {"urls": urls[:20]}))
    for _, urls in descs.items():
        if len(urls) > 1:
            findings.append(_finding("meta.description_duplicate", f"{len(urls)} pages share a meta description", urls[0], {"urls": urls[:20]}))
    html_pages = [p for p in pages if p.get("data")]
    if html_pages and not any_schema:
        findings.append(_finding("schema.none", "No structured data on the audited pages", "", {"pages": len(html_pages)}))

    # HTTPS
    if not site["https"]:
        findings.append(_finding("https.missing", "The site is served over plain HTTP", origin))
    elif now() < deadline:
        h = get("http://" + root.netloc + "/", 64 * 1024, 8)
        to = (h.redirects[0]["to"] if h.redirects else "")
        site["http_redirect"] = to or None
        if h.status and not to.startswith("https://"):
            findings.append(_finding("https.no_redirect", "http:// doesn't redirect to https://", "http://" + root.netloc + "/", {"status": h.status}))

    site.update(pages=len(pages), blocked_by_robots=blocked[:50], out_of_scope=out_of_scope, sitemap_urls=len(sitemap_urls),
                elapsed_ms=int((now() - started) * 1000), unavailable=UNAVAILABLE)
    for f in findings:
        f["diagnosis"] = diagnosis(f["rule"])
        f["fingerprint"] = f"{f['rule']}|{f['url']}"
    for pg in pages:
        pg.pop("parsed", None)
    return {"pages": pages, "site": site, "findings": findings, "cost": cost}


def health(findings: list) -> int:
    """0–100: each distinct issue costs points by severity (critical 15, warning 4, info 1)."""
    weight = {"critical": 15, "warning": 4, "info": 1}
    return max(0, 100 - sum(weight.get(f["severity"], 1) for f in findings))
