# app/sitehost/domains.py
#
# Custom domains for deployed sites, and a domain search to find one.
#
# Connecting a domain (Vercel / Netlify style):
#   1. the owner adds a host name to a target (normally production) — only
#      after that target has been deployed once, so there is a site to serve;
#   2. they add two DNS records at their registrar:
#        TXT   _aakaar-verify.<host>  "aakaar-verify=<token>"   proves ownership
#        CNAME <host> → <site host>   (subdomains)              routes visitors
#        A     <host> → public IP     (apex domains, or ALIAS/flattened CNAME)
#   3. "Check DNS" looks the records up; once the TXT record matches, the
#      domain is ACTIVE and SitesMiddleware serves the target's live release
#      on it. Routing is reported separately (DNS can take a while to spread).
#
# HTTPS: with SITEHOST_TLS=on-demand a front proxy (Caddy's on_demand_tls)
# asks GET /domains/tls-ask?domain=… before issuing a certificate, and gets a
# 200 only for ACTIVE domains — certificates are never issued for strangers'
# host names.
#
# Search: availability comes from RDAP (the registries' public lookup
# protocol, via the rdap.org bootstrap); live prices from registrars that
# publish them without an account (Porkbun). Everything else in the
# registrar comparison is descriptive and links to the registrar's own
# search, where the real price is shown. Outbound requests go only to those
# fixed hosts, with a validated domain name — never to a user-given URL.

from __future__ import annotations

import asyncio
import hashlib
import hmac
import ipaddress
import re
import threading
import time
from typing import Callable, Optional

from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from app.sitehost.models import CustomDomain, DeployTarget, DomainStatus, utcnow, iso
from app.sitehost.runtime import ctx

MAX_DOMAINS_PER_PROJECT = 20
VERIFY_PREFIX = "_aakaar-verify"
LABEL = re.compile(r"^(?!-)[a-z0-9-]{1,63}(?<!-)\Z")
# Registrable suffixes with two labels, so "shop.co.uk" counts as an apex.
TWO_PART_SUFFIXES = {
    "co.uk", "org.uk", "me.uk", "ac.uk", "co.in", "net.in", "org.in", "firm.in", "gen.in", "ind.in", "com.au", "net.au", "org.au",
    "co.nz", "com.br", "com.mx", "co.jp", "co.za", "com.sg", "com.my", "com.ph", "com.tr", "com.cn", "com.hk", "co.kr", "co.id",
}


class DomainError(Exception):
    def __init__(self, code: str, message: str, status: int = 400, extra: Optional[dict] = None):
        super().__init__(message)
        self.code, self.message, self.status, self.extra = code, message, status, extra or {}


# ── host names ───────────────────────────────────────────────────────────────
def normalize(raw: str) -> str:
    """'HTTPS://Www.Example.com/path' → 'www.example.com' (IDNs → punycode)."""
    host = (raw or "").strip().lower()
    host = re.sub(r"^[a-z][a-z0-9+.-]*://", "", host)
    host = host.split("/", 1)[0].split("?", 1)[0].split("#", 1)[0]
    host = host.rsplit("@", 1)[-1].split(":", 1)[0].strip(".")
    try:
        host = host.encode("idna").decode("ascii")
    except UnicodeError:
        raise DomainError("INVALID_DOMAIN", "That isn't a valid domain name.") from None
    return host


def validate(host: str) -> str:
    host = normalize(host)
    labels = host.split(".")
    if len(host) > 253 or len(labels) < 2 or not all(LABEL.match(l) for l in labels) or not re.fullmatch(r"[a-z]{2,63}|xn--[a-z0-9-]{1,59}", labels[-1]):
        raise DomainError("INVALID_DOMAIN", "Enter a domain like www.example.com or example.com.")
    try:
        ipaddress.ip_address(host)
        raise DomainError("INVALID_DOMAIN", "Use a domain name, not an IP address.")
    except ValueError:
        pass
    own = {d for d in (ctx.sites_domain, ctx.cname_target) if d}
    if host in ("localhost",) or any(host == d or host.endswith("." + d) for d in own):
        raise DomainError("RESERVED_DOMAIN", "That address belongs to this platform. Use a domain you own.")
    return host


def is_apex(host: str) -> bool:
    labels = host.split(".")
    return len(labels) == 2 or (len(labels) == 3 and ".".join(labels[-2:]) in TWO_PART_SUFFIXES)


# ── DNS ──────────────────────────────────────────────────────────────────────
class DnsUnavailable(Exception):
    pass


def _dns_lookup(name: str, rtype: str) -> list[str]:
    """Records of one type; [] when there are none. Raises DnsUnavailable on timeouts."""
    import dns.exception
    import dns.resolver

    r = dns.resolver.Resolver()
    r.lifetime = 5.0
    try:
        answer = r.resolve(name, rtype, raise_on_no_answer=False)
    except (dns.resolver.NXDOMAIN, dns.resolver.NoAnswer, dns.resolver.NoNameservers):
        return []
    except dns.exception.Timeout as exc:
        raise DnsUnavailable(str(exc)) from exc
    out = []
    for rec in answer:
        if rtype == "TXT":
            out.append(b"".join(rec.strings).decode("utf-8", "replace"))
        else:
            out.append(rec.to_text().lower().rstrip("."))
    return out


# Swappable for tests.
lookup: Callable[[str, str], list[str]] = _dns_lookup


def _session() -> Session:
    return Session(ctx.engine)


def _target(s: Session, owner: str, project_id: str, env: str) -> Optional[DeployTarget]:
    t = s.exec(select(DeployTarget).where(DeployTarget.project_id == project_id, DeployTarget.env == env)).first()
    return t if t and t.owner_uid == owner else None


def route_target(target: Optional[DeployTarget]) -> Optional[str]:
    """Where a CNAME for this target should point."""
    if not target:
        return None
    if ctx.cname_target:
        return ctx.cname_target
    return f"{target.slug}.{ctx.sites_domain}"


def records(dom: CustomDomain, target: Optional[DeployTarget]) -> list[dict]:
    host = dom.hostname
    out = [{"type": "TXT", "name": f"{VERIFY_PREFIX}.{host}", "value": f"aakaar-verify={dom.token}", "purpose": "verify", "ok": dom.ownership_ok}]
    cname = route_target(target)
    if is_apex(host):
        if ctx.public_ip:
            out.append({"type": "A", "name": host, "value": ctx.public_ip, "purpose": "route", "ok": dom.routing_ok})
        if cname:
            out.append({"type": "ALIAS", "name": host, "value": cname, "purpose": "route", "ok": dom.routing_ok, "optional": bool(ctx.public_ip), "note": "Use ALIAS / ANAME / CNAME flattening if your DNS provider supports it" + (" (instead of the A record)" if ctx.public_ip else "")})
    elif cname:
        out.append({"type": "CNAME", "name": host, "value": cname, "purpose": "route", "ok": dom.routing_ok})
    return out


def public_url(host: str) -> str:
    if ctx.tls_mode == "on-demand":
        return f"https://{host}"
    port = f":{ctx.sites_port}" if ctx.sites_port and ctx.sites_port not in ("80", "443") else ""
    return f"{ctx.sites_scheme}://{host}{port}"


def public(dom: CustomDomain, target: Optional[DeployTarget]) -> dict:
    live = bool(target and target.active_deployment_id)
    return {
        "id": dom.id, "hostname": dom.hostname, "env": dom.env, "status": dom.status, "apex": is_apex(dom.hostname),
        "ownership_ok": dom.ownership_ok, "routing_ok": dom.routing_ok, "last_error": dom.last_error,
        "last_checked_at": iso(dom.last_checked_at), "verified_at": iso(dom.verified_at), "created_at": iso(dom.created_at),
        "records": records(dom, target),
        "url": public_url(dom.hostname) if dom.status == DomainStatus.ACTIVE.value and live else None,
        "https": ctx.tls_mode == "on-demand",
        "target_live": live,
    }


# ── owner operations ────────────────────────────────────────────────────────
def list_domains(owner: str, project_id: str) -> list[dict]:
    with _session() as s:
        doms = s.exec(select(CustomDomain).where(CustomDomain.owner_uid == owner, CustomDomain.project_id == project_id).order_by(CustomDomain.created_at)).all()  # type: ignore[arg-type]
        targets = {}
        out = []
        for d in doms:
            if d.env not in targets:
                targets[d.env] = _target(s, owner, project_id, d.env)
            out.append(public(d, targets[d.env]))
    return out


def takeover_token(owner: str, project_id: str, host: str) -> str:
    """The TXT value that proves `owner` controls `host`'s DNS — stable per
    account + project + host, unguessable without the server's key."""
    from app.core.config import SECRET_KEY

    return hmac.new(f"takeover:{SECRET_KEY}".encode(), f"{owner}|{project_id}|{host}".encode(), hashlib.sha256).hexdigest()[:24]


def _proves(host: str, token: str) -> bool:
    try:
        txts = lookup(f"{VERIFY_PREFIX}.{host}", "TXT")
    except DnsUnavailable:
        return False
    return f"aakaar-verify={token}" in [t.strip().strip('"') for t in txts]


def _taken(owner: str, project_id: str, host: str) -> DomainError:
    token = takeover_token(owner, project_id, host)
    return DomainError(
        "DOMAIN_TAKEN",
        f"{host} is connected to another project. If it's yours, add this TXT record to its DNS and add the domain again — "
        "the DNS owner always wins.", 409,
        {"takeover": {"type": "TXT", "name": f"{VERIFY_PREFIX}.{host}", "value": f"aakaar-verify={token}"}},
    )


def add_domain(owner: str, project_id: str, hostname: str, env: str = "production") -> tuple[dict, bool]:
    host = validate(hostname)
    with _session() as s:
        target = _target(s, owner, project_id, env)
        if not target:
            raise DomainError("DEPLOY_FIRST", f"Deploy this project to {env} first, then connect a domain to it.", 409)
        existing = s.exec(select(CustomDomain).where(CustomDomain.hostname == host)).first()
        if existing:
            if existing.owner_uid == owner and existing.project_id == project_id:
                return public(existing, _target(s, owner, project_id, existing.env)), False
            # Held by someone else. Whoever controls the domain's DNS decides:
            # a claim — even a verified one — moves to an account that publishes
            # its own takeover record; without it, nothing changes (BUG-025).
            token = takeover_token(owner, project_id, host)
            if not _proves(host, token):
                raise _taken(owner, project_id, host)
            previous = (existing.owner_uid, existing.project_id)
            existing.owner_uid, existing.project_id, existing.env, existing.token = owner, project_id, env, token
            existing.ownership_ok, existing.status, existing.verified_at = True, DomainStatus.ACTIVE.value, utcnow()
            existing.routing_ok, existing.last_error, existing.last_checked_at = _points_here(host, target), None, utcnow()
            s.add(existing)
            s.commit()
            s.refresh(existing)
            invalidate()
            _audit_takeover(host, previous, (owner, project_id))
            return public(existing, target), True
        count = len(s.exec(select(CustomDomain.id).where(CustomDomain.owner_uid == owner, CustomDomain.project_id == project_id)).all())
        if count >= MAX_DOMAINS_PER_PROJECT:
            raise DomainError("TOO_MANY_DOMAINS", f"A project can have up to {MAX_DOMAINS_PER_PROJECT} domains.", 409)
        dom = CustomDomain(owner_uid=owner, project_id=project_id, env=env, hostname=host)
        s.add(dom)
        try:
            s.commit()
        except IntegrityError:
            # Another request claimed the same host a moment ago (BUG-024).
            s.rollback()
            raise _taken(owner, project_id, host) from None
        s.refresh(dom)
        return public(dom, target), True


def _audit_takeover(host: str, previous: tuple[str, str], now: tuple[str, str]) -> None:
    try:
        from app.services.audit_service import AuditService

        AuditService(ctx.engine).log("SITEHOST_DOMAIN_TAKEOVER", project_id=now[1], actor_type="USER",
                                     payload={"host": host, "from_owner": previous[0], "from_project": previous[1], "to_owner": now[0], "to_project": now[1]})
    except Exception:  # noqa: BLE001 — auditing must never undo the (committed) move
        pass


def _owned(s: Session, owner: str, domain_id: str) -> CustomDomain:
    dom = s.get(CustomDomain, domain_id)
    if not dom or dom.owner_uid != owner:
        raise DomainError("NOT_FOUND", "Domain not found.", 404)
    return dom


def _points_here(host: str, target: Optional[DeployTarget]) -> bool:
    expected = route_target(target)
    cnames = lookup(host, "CNAME")
    if expected and expected in cnames:
        return True
    addrs = set(lookup(host, "A"))
    if not addrs:
        return False
    if ctx.public_ip and ctx.public_ip in addrs:
        return True
    # ALIAS / flattened CNAME: the apex answers with the target's own addresses
    return bool(expected and addrs & set(lookup(expected, "A")))


def check_domain(owner: str, domain_id: str) -> dict:
    with _session() as s:
        dom = _owned(s, owner, domain_id)
        target = _target(s, owner, dom.project_id, dom.env)
        errors = []
        try:
            txts = lookup(f"{VERIFY_PREFIX}.{dom.hostname}", "TXT")
            dom.ownership_ok = f"aakaar-verify={dom.token}" in [t.strip().strip('"') for t in txts]
            if not dom.ownership_ok:
                errors.append(f"TXT record {VERIFY_PREFIX}.{dom.hostname} not found yet" if not txts else f"TXT record {VERIFY_PREFIX}.{dom.hostname} has a different value")
            dom.routing_ok = _points_here(dom.hostname, target)
            if not dom.routing_ok:
                errors.append(f"{dom.hostname} doesn't point to this platform yet")
        except DnsUnavailable:
            errors.append("DNS lookup timed out — try again in a minute")
        dom.last_checked_at = utcnow()
        dom.last_error = "; ".join(errors) or None
        if dom.ownership_ok and dom.status != DomainStatus.ACTIVE.value:
            dom.status = DomainStatus.ACTIVE.value
            dom.verified_at = utcnow()
        s.add(dom)
        s.commit()
        s.refresh(dom)
        out = public(dom, target)
    invalidate()
    return out


def remove_domain(owner: str, domain_id: str) -> None:
    with _session() as s:
        dom = _owned(s, owner, domain_id)
        s.delete(dom)
        s.commit()
    invalidate()


# ── serving lookup (used by SitesMiddleware) ────────────────────────────────
_lock = threading.Lock()
_active: dict[str, str] = {}  # hostname → target id
_loaded_at = 0.0
TTL = 10.0


def invalidate() -> None:
    global _loaded_at
    with _lock:
        _loaded_at = 0.0


def fresh() -> bool:
    return time.monotonic() - _loaded_at < TTL


def cached_target(host: str) -> Optional[str]:
    """No I/O; only meaningful when fresh()."""
    return _active.get(host)


def target_for(host: str) -> Optional[str]:
    """ACTIVE domain → its target id (reloads the table at most every TTL seconds)."""
    global _active, _loaded_at
    if not fresh():
        with _session() as s:
            rows = s.exec(select(CustomDomain).where(CustomDomain.status == DomainStatus.ACTIVE.value)).all()
            active = {}
            for d in rows:
                t = s.exec(select(DeployTarget).where(DeployTarget.project_id == d.project_id, DeployTarget.env == d.env)).first()
                if t and t.owner_uid == d.owner_uid:
                    active[d.hostname] = t.id
        with _lock:
            _active, _loaded_at = active, time.monotonic()
    return _active.get(host)


def tls_allowed(host: str) -> bool:
    try:
        host = normalize(host)
    except DomainError:
        return False
    return target_for(host) is not None


# ── domain search & registrar comparison ───────────────────────────────────
SEARCH_TLDS = ["com", "net", "org", "io", "dev", "app", "co", "ai", "xyz", "in", "site", "tech"]

# Descriptive facts only; prices come live (where published) or from the
# registrar's own page via `search_url`. Checked mid-2026 — registrars change
# offers, so the UI says so.
REGISTRARS = [
    {
        "id": "cloudflare", "name": "Cloudflare Registrar", "search_url": "https://domains.cloudflare.com/?domain={domain}",
        "dns_url": "https://dash.cloudflare.com/", "pricing": "At cost — no markup; renewal costs the same as the first year",
        "features": {"whois_privacy": True, "dns": True, "dnssec": True, "email_forwarding": True, "ssl": True, "url_forwarding": True},
        "notes": "Needs a Cloudflare account and uses Cloudflare DNS. Not every TLD is offered.",
    },
    {
        "id": "porkbun", "name": "Porkbun", "search_url": "https://porkbun.com/checkout/search?q={domain}",
        "dns_url": "https://porkbun.com/account/domainsSpeedy", "pricing": "Low prices, published openly (shown live here)",
        "features": {"whois_privacy": True, "dns": True, "dnssec": True, "email_forwarding": True, "ssl": True, "url_forwarding": True},
        "notes": "Free WHOIS privacy, SSL, email and URL forwarding on every domain.",
    },
    {
        "id": "namecheap", "name": "Namecheap", "search_url": "https://www.namecheap.com/domains/registration/results/?domain={domain}",
        "dns_url": "https://ap.www.namecheap.com/domains/list/", "pricing": "First-year promos; renewal usually higher",
        "features": {"whois_privacy": True, "dns": True, "dnssec": True, "email_forwarding": True, "ssl": False, "url_forwarding": True},
        "notes": "Free WHOIS privacy for life. SSL certificates are a paid add-on.",
    },
    {
        "id": "godaddy", "name": "GoDaddy", "search_url": "https://www.godaddy.com/domainsearch/find?domainToCheck={domain}",
        "dns_url": "https://dcc.godaddy.com/control/portfolio", "pricing": "Low first year; renewals are among the highest",
        "features": {"whois_privacy": True, "dns": True, "dnssec": True, "email_forwarding": False, "ssl": False, "url_forwarding": True},
        "notes": "Largest registrar with 24/7 phone support. Many paid upsells at checkout.",
    },
    {
        "id": "hostinger", "name": "Hostinger", "search_url": "https://www.hostinger.com/domain-name-search?domain={domain}",
        "dns_url": "https://hpanel.hostinger.com/domains", "pricing": "Cheap first year, often bundled with hosting",
        "features": {"whois_privacy": True, "dns": True, "dnssec": False, "email_forwarding": True, "ssl": False, "url_forwarding": True},
        "notes": "Good value when bought with a hosting plan.",
    },
    {
        "id": "squarespace", "name": "Squarespace Domains", "search_url": "https://domains.squarespace.com/domain-search?query={domain}",
        "dns_url": "https://account.squarespace.com/domains", "pricing": "Higher, simple flat pricing",
        "features": {"whois_privacy": True, "dns": True, "dnssec": True, "email_forwarding": True, "ssl": True, "url_forwarding": True},
        "notes": "Formerly Google Domains. Clean, simple interface.",
    },
]

_search_cache: dict[str, tuple[float, Optional[bool]]] = {}
_price_cache: dict[str, object] = {"at": 0.0, "data": None, "fetched_at": None}
AVAIL_TTL = 600.0
PRICE_TTL = 12 * 3600.0


def search_names(query: str) -> tuple[str, list[str]]:
    """'My Shop' → ('myshop', [myshop.com, …]); 'myshop.io' puts myshop.io first."""
    q = normalize(query.replace(" ", "")) if query else ""
    if not q:
        raise DomainError("INVALID_QUERY", "Type a name to search for.")
    parts = q.split(".")
    base = re.sub(r"[^a-z0-9-]", "", parts[0]).strip("-")[:63]
    if not base or not LABEL.match(base):
        raise DomainError("INVALID_QUERY", "Use letters, numbers and hyphens.")
    asked = ".".join([base] + parts[1:]) if len(parts) > 1 else None
    names = ([asked] if asked else []) + [f"{base}.{t}" for t in SEARCH_TLDS if f"{base}.{t}" != asked]
    return base, names


async def _rdap(client, domain: str) -> Optional[bool]:
    """True = available, False = registered, None = couldn't tell."""
    hit = _search_cache.get(domain)
    if hit and time.monotonic() - hit[0] < AVAIL_TTL:
        return hit[1]
    try:
        r = await client.get(f"https://rdap.org/domain/{domain}")
        result = True if r.status_code == 404 else False if r.status_code == 200 else None
    except Exception:
        result = None
    if result is not None:
        _search_cache[domain] = (time.monotonic(), result)
    return result


async def _prices(client=None) -> tuple[Optional[dict], Optional[str]]:
    """Porkbun's public price list (every TLD, ~80 KB, slow: ~10 s). Cached 12 h,
    and warmed in the background at startup (warm_prices) so searches don't wait."""
    if _price_cache["data"] is not None and time.monotonic() - float(_price_cache["at"]) < PRICE_TTL:  # type: ignore[arg-type]
        return _price_cache["data"], _price_cache["fetched_at"]  # type: ignore[return-value]
    import httpx

    try:
        async with httpx.AsyncClient(timeout=25.0, headers={"User-Agent": "Aakaar-Deployer/1.0", "Accept": "application/json"}) as own:
            r = await own.post("https://api.porkbun.com/api/json/v3/pricing/get", json={})
        body = r.json()
        if body.get("status") != "SUCCESS":
            return None, None
        data = {tld: {"registration": p.get("registration"), "renewal": p.get("renewal")} for tld, p in body.get("pricing", {}).items() if isinstance(p, dict)}
        _price_cache.update(at=time.monotonic(), data=data, fetched_at=iso(utcnow()))
        return data, _price_cache["fetched_at"]  # type: ignore[return-value]
    except Exception:
        return None, None


def warm_prices() -> None:
    """Fetch the price list ahead of the first search (run on a background thread)."""
    try:
        asyncio.run(_prices())
    except Exception:  # noqa: BLE001 — prices are a nice-to-have
        pass


async def search(query: str) -> dict:
    import httpx

    base, names = search_names(query)
    async with httpx.AsyncClient(timeout=6.0, follow_redirects=True, headers={"User-Agent": "Aakaar-Deployer/1.0", "Accept": "application/rdap+json"}) as client:
        avail, (prices, prices_at) = await asyncio.gather(asyncio.gather(*[_rdap(client, n) for n in names]), _prices())
    results = []
    for name, ok in zip(names, avail):
        tld = name.split(".", 1)[1]
        p = (prices or {}).get(tld)
        results.append({"domain": name, "tld": tld, "available": ok, "prices": {"porkbun": p} if p else {}})
    return {
        "query": base,
        "results": results,
        "registrars": REGISTRARS,
        "live_prices": {"porkbun": {"currency": "USD", "fetched_at": prices_at}} if prices else {},
        "sources": {"availability": "RDAP (registry lookup via rdap.org)", "prices": "Porkbun public pricing API" if prices else None},
    }
