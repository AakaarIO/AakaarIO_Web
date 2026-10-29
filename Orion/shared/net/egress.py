"""Outbound requests to tenant-supplied addresses (security review F4, F12).

A data source, webhook or connector URL is chosen by a workspace member, so
every outbound request to one goes through here:

- the host is resolved once and every address is checked: no private,
  loopback, link-local (cloud metadata), CGNAT, reserved, multicast or
  unspecified address;
- the connection then goes to the address that was checked — the URL is
  rewritten to the IP, with the Host header and TLS SNI/certificate check
  still using the name — so DNS can't be re-pointed between check and
  connect (DNS rebinding);
- redirects are followed by hand, each hop checked the same way;
- response bodies are capped.

Private addresses are allowed only with ORION_ALLOW_PRIVATE_EGRESS=true (local
development against a local Postgres/MinIO, never in production).
"""

from __future__ import annotations

import ipaddress
import socket
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from urllib.parse import urljoin, urlsplit, urlunsplit

import httpx

MAX_REDIRECTS = 5
DEFAULT_MAX_BYTES = 200 * 1024 * 1024
_CGNAT = ipaddress.ip_network("100.64.0.0/10")


class EgressError(Exception):
    """The destination isn't allowed, or the request failed."""


def _private_allowed() -> bool:
    from shared.config.settings import get_settings

    return bool(get_settings().allow_private_egress)


def _bad(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return (ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast
            or ip.is_unspecified or (isinstance(ip, ipaddress.IPv4Address) and ip in _CGNAT))


def resolve_public(host: str, port: int) -> str:
    """The host's first allowed address, after checking all of them."""
    if not host:
        raise EgressError("no host")
    try:
        infos = socket.getaddrinfo(host.strip("[]"), port, proto=socket.IPPROTO_TCP)
    except socket.gaierror as exc:
        raise EgressError(f"{host} does not resolve") from exc
    addresses = [ipaddress.ip_address(info[4][0].split("%")[0]) for info in infos]
    if not addresses:
        raise EgressError(f"{host} does not resolve")
    if not _private_allowed():
        for ip in addresses:
            if _bad(ip):
                raise EgressError(f"{host} points at a private or reserved address — not allowed")
    return str(addresses[0])


def check_host(host: str, port: int) -> str:
    """For clients that connect themselves (S3/boto, Postgres/libpq): returns
    the checked address so the caller can pin it (e.g. libpq hostaddr)."""
    return resolve_public(host, port)


@dataclass
class _Target:
    url: str
    host: str
    pinned_url: str


def _pin(url: str) -> _Target:
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https"):
        raise EgressError("only http and https URLs are allowed")
    if parts.username or parts.password:
        raise EgressError("credentials in the URL aren't allowed")
    host = parts.hostname or ""
    port = parts.port or (443 if parts.scheme == "https" else 80)
    ip = resolve_public(host, port)
    netloc = (f"[{ip}]" if ":" in ip else ip) + (f":{parts.port}" if parts.port else "")
    return _Target(url=url, host=host, pinned_url=urlunsplit((parts.scheme, netloc, parts.path, parts.query, "")))


@contextmanager
def guarded_stream(method: str, url: str, *, headers: dict[str, str] | None = None, params: dict[str, object] | None = None,
                   auth: httpx.Auth | tuple[str, str] | None = None, timeout: float = 30.0,
                   content: bytes | None = None, follow_redirects: bool = True) -> Iterator[httpx.Response]:
    """Open a response to a tenant URL, following redirects safely."""
    current = url
    origin = urlsplit(url).hostname
    with httpx.Client(timeout=timeout, follow_redirects=False) as client:
        for _ in range(MAX_REDIRECTS + 1):
            t = _pin(current)
            # Credentials (auth, API-key headers/params) never follow a redirect to another host.
            same = urlsplit(current).hostname == origin
            hdrs = {**((headers or {}) if same else {}), "Host": urlsplit(current).netloc.split("@")[-1]}
            request = client.build_request(method, t.pinned_url, headers=hdrs, params=params if current == url else None,
                                           content=content if current == url else None)
            if auth is not None and current == url:
                request = next(httpx.BasicAuth(*auth).auth_flow(request)) if isinstance(auth, tuple) else request
            request.extensions["sni_hostname"] = t.host
            try:
                response = client.send(request, stream=True)
            except httpx.HTTPError as exc:
                raise EgressError(f"request to {t.host} failed: {exc.__class__.__name__}") from exc
            if response.is_redirect and follow_redirects:
                location = response.headers.get("location", "")
                response.close()
                if not location:
                    raise EgressError("redirect without a location")
                current = urljoin(current, location)
                continue
            try:
                yield response
            finally:
                response.close()
            return
    raise EgressError(f"more than {MAX_REDIRECTS} redirects")


def guarded_request(method: str, url: str, *, max_bytes: int = DEFAULT_MAX_BYTES, **kw: object) -> tuple[int, dict[str, str], bytes]:
    with guarded_stream(method, url, **kw) as response:  # type: ignore[arg-type]
        body = bytearray()
        for chunk in response.iter_bytes():
            body += chunk
            if len(body) > max_bytes:
                raise EgressError(f"response is larger than {max_bytes // (1024 * 1024)} MB")
        return response.status_code, dict(response.headers), bytes(body)


__all__ = ["EgressError", "check_host", "guarded_request", "guarded_stream", "resolve_public"]
