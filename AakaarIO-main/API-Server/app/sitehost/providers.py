# app/sitehost/providers.py
#
# Connected provider accounts and what the engine does with them.
#
#   Accounts     a Cloudflare API token (DNS automation) or a GitHub token
#                (private repositories). The token is checked against the
#                provider before it's saved, stored encrypted (vault.py), and
#                never returned — the API shows a label and the last 4 chars.
#
#   Cloudflare   auto_dns(domain): find the zone that holds the domain, then
#   DNS          make exactly the records the domain needs —
#                  TXT  _aakaar-verify.<host>   ownership
#                  CNAME <host> → site host     (Cloudflare flattens it at the
#                                                apex), or A → public IP
#                Rules: only records at those exact names are read or written;
#                one that already has the right value is left alone; one that
#                conflicts (same name, other value) is NOT changed unless the
#                caller passes replace=True — then only that record is
#                updated. Unrelated records are never touched. Then the domain
#                is checked as usual (domains.check_domain).
#
# Route 53 and other providers: not automated yet — the manual records shown
# for every domain work with any DNS provider.

from __future__ import annotations

from typing import Optional

import httpx
from sqlmodel import Session, select

from app.sitehost import domains, vault
from app.sitehost.models import CustomDomain, DeployTarget, ProviderAccount, iso
from app.sitehost.runtime import ctx

PROVIDERS = ("cloudflare", "github")
CF = "https://api.cloudflare.com/client/v4"
GH = "https://api.github.com"
MAX_ACCOUNTS = 20


class ProviderError(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


def _session() -> Session:
    return Session(ctx.engine)


def client(**kw) -> httpx.Client:
    """Swappable in tests (MockTransport)."""
    return httpx.Client(timeout=15.0, **kw)


# ── accounts ─────────────────────────────────────────────────────────────────
def _public(a: ProviderAccount, token: Optional[str] = None) -> dict:
    return {"id": a.id, "provider": a.provider, "label": a.label, "token_preview": vault.mask(token) if token else "••••••••", "created_at": iso(a.created_at)}


def _verify_token(provider: str, token: str) -> str:
    """Check the token with the provider; returns a default label."""
    with client() as c:
        try:
            if provider == "cloudflare":
                r = c.get(f"{CF}/user/tokens/verify", headers={"Authorization": f"Bearer {token}"})
                body = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
                if r.status_code != 200 or not body.get("success") or body.get("result", {}).get("status") != "active":
                    raise ProviderError("TOKEN_INVALID", "Cloudflare didn't accept that API token (it must be active). Create one with “Zone · DNS · Edit” permission.")
                return "Cloudflare"
            r = c.get(f"{GH}/user", headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"})
            if r.status_code != 200:
                raise ProviderError("TOKEN_INVALID", "GitHub didn't accept that token. Use a fine-grained token with read access to the repository contents.")
            return f"GitHub · {r.json().get('login', 'account')}"
        except httpx.HTTPError as e:
            raise ProviderError("PROVIDER_UNREACHABLE", f"Couldn't reach {provider.title()} to check the token ({type(e).__name__}).", 502) from None


def add_account(owner: str, provider: str, token: str, label: str = "") -> dict:
    if provider not in PROVIDERS:
        raise ProviderError("INVALID_PROVIDER", f"Provider must be one of: {', '.join(PROVIDERS)}.")
    token = (token or "").strip()
    if not 10 <= len(token) <= 400:
        raise ProviderError("TOKEN_INVALID", "That doesn't look like an API token.")
    default_label = _verify_token(provider, token)
    try:
        sealed = vault.seal(token)
    except vault.VaultError as e:
        raise ProviderError("VAULT_UNAVAILABLE", str(e), 503) from None
    with _session() as s:
        if len(s.exec(select(ProviderAccount.id).where(ProviderAccount.owner_uid == owner)).all()) >= MAX_ACCOUNTS:
            raise ProviderError("TOO_MANY_ACCOUNTS", f"Up to {MAX_ACCOUNTS} connected accounts.", 409)
        acc = ProviderAccount(owner_uid=owner, provider=provider, label=(label.strip() or default_label)[:80], token_enc=sealed)
        s.add(acc)
        s.commit()
        s.refresh(acc)
        return _public(acc, token)


def list_accounts(owner: str) -> list[dict]:
    with _session() as s:
        rows = s.exec(select(ProviderAccount).where(ProviderAccount.owner_uid == owner).order_by(ProviderAccount.created_at)).all()  # type: ignore[arg-type]
    out = []
    for a in rows:
        try:
            out.append(_public(a, vault.open_(a.token_enc)))
        except vault.VaultError:
            out.append(_public(a))
    return out


def remove_account(owner: str, account_id: str) -> None:
    with _session() as s:
        a = s.get(ProviderAccount, account_id)
        if not a or a.owner_uid != owner:
            raise ProviderError("NOT_FOUND", "Account not found.", 404)
        s.delete(a)
        s.commit()


def token_for(owner: str, account_id: str, provider: str) -> str:
    with _session() as s:
        a = s.get(ProviderAccount, account_id)
        if not a or a.owner_uid != owner or a.provider != provider:
            raise ProviderError("NOT_FOUND", f"No connected {provider.title()} account with that id.", 404)
        enc = a.token_enc
    try:
        return vault.open_(enc)
    except vault.VaultError as e:
        raise ProviderError("VAULT_UNAVAILABLE", str(e), 503) from None


# ── Cloudflare DNS automation ───────────────────────────────────────────────
def _cf(c: httpx.Client, token: str, method: str, path: str, **kw) -> dict:
    try:
        r = c.request(method, f"{CF}{path}", headers={"Authorization": f"Bearer {token}"}, **kw)
    except httpx.HTTPError as e:
        raise ProviderError("PROVIDER_UNREACHABLE", f"Couldn't reach Cloudflare ({type(e).__name__}). Nothing was changed.", 502) from None
    if r.status_code == 429:
        raise ProviderError("PROVIDER_RATE_LIMITED", "Cloudflare is rate-limiting requests — try again in a minute.", 429)
    if r.status_code in (401, 403):
        raise ProviderError("PROVIDER_FORBIDDEN", "The Cloudflare token isn't allowed to do that — it needs “Zone · DNS · Edit” for this domain's zone.", 403)
    try:
        body = r.json()
    except ValueError:
        raise ProviderError("PROVIDER_ERROR", f"Cloudflare answered {r.status_code}.", 502) from None
    if not body.get("success"):
        msg = "; ".join(e.get("message", "") for e in body.get("errors", []) if isinstance(e, dict)) or f"HTTP {r.status_code}"
        raise ProviderError("PROVIDER_ERROR", f"Cloudflare: {msg}", 502)
    return body


def _zone_for(c: httpx.Client, token: str, host: str) -> dict:
    labels = host.split(".")
    for i in range(len(labels) - 1):  # longest candidate first: a.b.example.com, b.example.com, example.com
        name = ".".join(labels[i:])
        body = _cf(c, token, "GET", "/zones", params={"name": name, "status": "active"})
        if body.get("result"):
            return body["result"][0]
    raise ProviderError("ZONE_NOT_FOUND", f"None of the zones this Cloudflare token can see contains {host}. Add the domain to Cloudflare (or use a token for its account) first.", 404)


def _wanted(dom: CustomDomain, target: Optional[DeployTarget]) -> list[dict]:
    """The records to create, from the same source as the manual instructions."""
    out = []
    for r in domains.records(dom, target):
        if r["type"] == "TXT":
            out.append({"type": "TXT", "name": r["name"], "content": f'"{r["value"]}"', "raw": r["value"]})
        elif r["type"] == "A":
            out.append({"type": "A", "name": r["name"], "content": r["value"], "raw": r["value"]})
        elif r["type"] in ("CNAME", "ALIAS") and not any(x["type"] == "A" for x in out):
            out.append({"type": "CNAME", "name": r["name"], "content": r["value"], "raw": r["value"]})  # Cloudflare flattens CNAME at the apex
    return out


def auto_dns(owner: str, domain_id: str, account_id: str, replace: bool = False) -> dict:
    """Create the domain's records in Cloudflare (see module notes). Returns {actions, domain}."""
    token = token_for(owner, account_id, "cloudflare")
    with _session() as s:
        dom = s.get(CustomDomain, domain_id)
        if not dom or dom.owner_uid != owner:
            raise ProviderError("NOT_FOUND", "Domain not found.", 404)
        dom = CustomDomain.model_validate(dom.model_dump())
        target = s.exec(select(DeployTarget).where(DeployTarget.project_id == dom.project_id, DeployTarget.env == dom.env)).first()
        target = DeployTarget.model_validate(target.model_dump()) if target else None
    wanted = _wanted(dom, target)
    if not any(w["type"] != "TXT" for w in wanted):
        raise ProviderError("NO_ROUTE", "This domain has no routing record yet — deploy the project to production first.", 409)
    actions = []
    with client() as c:
        zone = _zone_for(c, token, dom.hostname)
        zid = zone["id"]
        for w in wanted:
            existing = _cf(c, token, "GET", f"/zones/{zid}/dns_records", params={"name": w["name"], "per_page": 100}).get("result", [])
            same_type = [e for e in existing if e.get("type") == w["type"]]
            if w["type"] == "TXT":
                if any(e.get("content", "").strip('"') == w["raw"] for e in same_type):
                    actions.append({"type": "TXT", "name": w["name"], "action": "exists"})
                    continue
                # other TXT records at that name are someone else's — add ours beside them
                _cf(c, token, "POST", f"/zones/{zid}/dns_records", json={"type": "TXT", "name": w["name"], "content": w["content"], "ttl": 1})
                actions.append({"type": "TXT", "name": w["name"], "action": "created"})
                continue
            # routing: A / AAAA / CNAME at this exact name decide where visitors go
            routing = [e for e in existing if e.get("type") in ("A", "AAAA", "CNAME")]
            if any(e.get("type") == w["type"] and e.get("content", "").rstrip(".").lower() == w["raw"].lower() for e in routing):
                actions.append({"type": w["type"], "name": w["name"], "action": "exists"})
                continue
            if routing and not replace:
                found = ", ".join(f"{e.get('type')} {e.get('content')}" for e in routing[:3])
                actions.append({"type": w["type"], "name": w["name"], "action": "conflict", "existing": found})
                continue
            body = {"type": w["type"], "name": w["name"], "content": w["raw"], "ttl": 1, "proxied": False}
            if routing:
                first, rest = routing[0], routing[1:]
                _cf(c, token, "PUT", f"/zones/{zid}/dns_records/{first['id']}", json=body)
                for e in rest:  # only records at this exact name that would compete with ours
                    _cf(c, token, "DELETE", f"/zones/{zid}/dns_records/{e['id']}")
                actions.append({"type": w["type"], "name": w["name"], "action": "replaced", "previous": f"{first.get('type')} {first.get('content')}"})
            else:
                _cf(c, token, "POST", f"/zones/{zid}/dns_records", json=body)
                actions.append({"type": w["type"], "name": w["name"], "action": "created"})
    checked = domains.check_domain(owner, domain_id)
    return {"zone": zone.get("name"), "actions": actions, "domain": checked, "conflicts": sum(a["action"] == "conflict" for a in actions)}
