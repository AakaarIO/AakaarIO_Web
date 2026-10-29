# app/maintenance/netguard.py
#
# Outbound requests on a user's behalf — monitoring checks, webhooks, store
# APIs — go through here, so a URL someone types can't make this server probe
# its own network:
#
#   • only http / https, to hosts whose every resolved address is public
#     (no loopback, private, link-local / cloud metadata, multicast, reserved);
#     every redirect hop is checked again, at most 5 hops
#   • the connection goes to the address that was checked, not a second DNS
#     answer (security review F12: DNS rebinding), with the original Host
#     header and TLS name; credentials are dropped on a redirect to another host
#   • responses are read up to a byte cap, with a timeout
#   • failures come back classified (dns, timeout, tls, connect, too_large,
#     blocked, http) — the evidence the incident engine and diagnosis use
#
# Sites hosted by this platform (Deployer.io / Site Host) are fetched through
# the app's own routing (ASGI), not the network — the same path the platform's
# health checks use.
#
# MAINT_ALLOW_PRIVATE_TARGETS=true lifts the address rule (development only:
# e.g. monitoring a site on localhost).

from __future__ import annotations

import asyncio
import ipaddress
import os
import socket
import ssl
import time
from dataclasses import dataclass, field
from typing import Optional
from urllib.parse import urljoin, urlsplit

import httpx

UA = "AakaarIO-Maintenance/1.0 (+https://aakaar.io)"
MAX_BYTES = 2 * 1024 * 1024


@dataclass
class Fetched:
    url: str
    status: Optional[int] = None
    headers: dict = field(default_factory=dict)
    body: bytes = b""
    ms: int = 0
    final_url: str = ""
    redirects: list = field(default_factory=list)
    error_kind: Optional[str] = None   # dns | timeout | tls | connect | too_large | blocked | invalid
    error: Optional[str] = None

    @property
    def ok_transport(self) -> bool:
        return self.error_kind is None

    def text(self, limit: int = MAX_BYTES) -> str:
        return self.body[:limit].decode("utf-8", "replace")


class Blocked(Exception):
    pass


def allow_private() -> bool:
    return (os.getenv("MAINT_ALLOW_PRIVATE_TARGETS") or "").strip().lower() in ("1", "true", "yes")


def _internal_host(host: str) -> bool:
    """A host served by this platform's Site Host engine (a site address or a verified custom domain)."""
    try:
        from app.sitehost import domains
        from app.sitehost.runtime import ctx
        from app.sitehost.sites import site_labels

        return site_labels(host, ctx.sites_domain) is not None or domains.target_for(host) is not None
    except Exception:  # noqa: BLE001
        return False


def resolve_public(host: str) -> list[str]:
    """Addresses of `host`, or Blocked if any is not public."""
    try:
        infos = socket.getaddrinfo(host, None, proto=socket.IPPROTO_TCP)
    except socket.gaierror as e:
        raise LookupError(f"DNS lookup failed for {host}: {e.strerror or e}") from None
    addrs = sorted({i[4][0] for i in infos})
    if not allow_private():
        for a in addrs:
            ip = ipaddress.ip_address(a.split("%")[0])
            if not ip.is_global or ip.is_multicast or ip.is_reserved:
                raise Blocked(f"{host} resolves to a non-public address ({a}); monitoring only reaches public sites.")
    return addrs


_CREDENTIAL_HEADERS = {"authorization", "cookie", "proxy-authorization", "x-api-key"}


def _pinned(url: str, address: str) -> tuple[str, str, dict]:
    """(url with the host replaced by the checked address, Host header value, request extensions)."""
    parts = urlsplit(url)
    ip = ipaddress.ip_address(address.split("%")[0])
    literal = f"[{ip}]" if ip.version == 6 else str(ip)
    netloc = literal + (f":{parts.port}" if parts.port else "")
    name = f"[{parts.hostname}]" if ":" in (parts.hostname or "") else parts.hostname   # IPv6 literal keeps its brackets
    host_header = name + (f":{parts.port}" if parts.port else "")
    ext = {"sni_hostname": parts.hostname} if parts.scheme == "https" else {}
    return parts._replace(netloc=netloc).geturl(), host_header, ext


def validate_url(url: str) -> tuple[str, str]:
    """(scheme, host) of a monitorable URL, or ValueError."""
    parts = urlsplit((url or "").strip())
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ValueError("Use a full http:// or https:// address.")
    if parts.username or parts.password:
        raise ValueError("Don't put credentials in the URL — add them to the component's secret instead.")
    return parts.scheme, parts.hostname.lower()


async def _asgi(method: str, url: str, headers: dict, body: Optional[bytes], timeout: float) -> httpx.Response:
    from app.sitehost.runtime import ctx

    parts = urlsplit(url)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=ctx.asgi_app), base_url=f"http://{parts.netloc}", timeout=timeout) as c:
        path = (parts.path or "/") + (f"?{parts.query}" if parts.query else "")
        return await c.request(method, path, headers=headers, content=body)


def fetch(url: str, method: str = "GET", headers: Optional[dict] = None, body: Optional[bytes] = None, timeout: float = 10.0, max_bytes: int = MAX_BYTES, max_redirects: int = 5) -> Fetched:
    """One request with the rules above. Never raises."""
    out = Fetched(url=url)
    hdrs = {"User-Agent": UA, **(headers or {})}
    current = url
    started = time.perf_counter()
    try:
        for _ in range(max_redirects + 1):
            scheme, host = validate_url(current)
            internal = _internal_host(host)
            if internal:
                from app.sitehost.runtime import ctx

                if ctx.asgi_app is None:
                    raise Blocked("This server can't check its own hosted sites right now.")
                r = asyncio.run(_asgi(method, current, hdrs, body, timeout))
                data = r.content[:max_bytes]
            else:
                address = resolve_public(host)[0]
                target, host_header, ext = _pinned(current, address)
                with httpx.Client(timeout=timeout, follow_redirects=False, verify=True) as c:
                    req = c.build_request(method, target, headers={**hdrs, "Host": host_header}, content=body, extensions=ext)
                    with c.send(req, stream=True) as r:
                        chunks, size = [], 0
                        for chunk in r.iter_bytes():
                            size += len(chunk)
                            if size > max_bytes:
                                out.error_kind, out.error = "too_large", f"Response larger than {max_bytes // 1024} KB."
                                break
                            chunks.append(chunk)
                        data = b"".join(chunks)
            if r.status_code in (301, 302, 303, 307, 308) and r.headers.get("location"):
                nxt = urljoin(current, r.headers["location"])
                out.redirects.append({"status": r.status_code, "to": nxt})
                if (urlsplit(nxt).hostname or "").lower() != host:
                    hdrs = {k: v for k, v in hdrs.items() if k.lower() not in _CREDENTIAL_HEADERS}
                current = nxt
                if r.status_code == 303:
                    method, body = "GET", None
                continue
            out.status, out.headers, out.body, out.final_url = r.status_code, {k.lower(): v for k, v in r.headers.items()}, data, current
            break
        else:
            out.error_kind, out.error = "too_many_redirects", f"More than {max_redirects} redirects."
    except Blocked as e:
        out.error_kind, out.error = "blocked", str(e)
    except LookupError as e:
        out.error_kind, out.error = "dns", str(e)
    except ValueError as e:
        out.error_kind, out.error = "invalid", str(e)
    except httpx.TimeoutException:
        out.error_kind, out.error = "timeout", f"No response within {timeout:.0f} s."
    except httpx.ConnectError as e:
        msg = str(e)
        if "CERTIFICATE" in msg.upper() or "SSL" in msg.upper():
            out.error_kind, out.error = "tls", f"TLS/certificate error: {msg[:200]}"
        else:
            out.error_kind, out.error = "connect", f"Couldn't connect: {msg[:200]}"
    except httpx.HTTPError as e:
        out.error_kind, out.error = "connect", f"{type(e).__name__}: {str(e)[:200]}"
    out.ms = int((time.perf_counter() - started) * 1000)
    return out


def certificate(host: str, port: int = 443, timeout: float = 10.0) -> dict:
    """The TLS certificate a host presents: {ok, not_after, days_left, issuer, subject, error}."""
    try:
        address = resolve_public(host)[0]          # connect to the checked address (F12)
        ctx = ssl.create_default_context()
        with socket.create_connection((address, port), timeout=timeout) as sock, ctx.wrap_socket(sock, server_hostname=host) as tls:
            cert = tls.getpeercert()
        not_after = ssl.cert_time_to_seconds(cert["notAfter"])
        days = int((not_after - time.time()) // 86400)
        issuer = dict(x[0] for x in cert.get("issuer", ())).get("organizationName", "")
        subject = dict(x[0] for x in cert.get("subject", ())).get("commonName", "")
        return {"ok": True, "days_left": days, "not_after": cert["notAfter"], "issuer": issuer, "subject": subject, "error": None}
    except ssl.SSLCertVerificationError as e:
        return {"ok": False, "error": f"Certificate not trusted: {e.verify_message or e}", "kind": "tls"}
    except Blocked as e:
        return {"ok": False, "error": str(e), "kind": "blocked"}
    except LookupError as e:
        return {"ok": False, "error": str(e), "kind": "dns"}
    except (OSError, ssl.SSLError) as e:
        return {"ok": False, "error": f"TLS connection failed: {e}", "kind": "connect"}
