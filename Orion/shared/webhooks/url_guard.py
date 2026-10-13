"""SSRF guard for outbound webhook URLs.

A tenant chooses where Orion POSTs. Without this check a subscription could
point at the cloud metadata service (169.254.169.254), localhost admin ports,
or anything else inside the VPC. URLs are checked when a subscription is
created *and* again right before each delivery, because DNS can change in
between (rebinding).
"""

from __future__ import annotations

import ipaddress
import socket
from urllib.parse import urlsplit

from shared.config.settings import get_settings


class UnsafeWebhookURLError(ValueError):
    pass


def _private_allowed() -> bool:
    return get_settings().environment in ("local", "test")


def check_url(url: str, *, resolve: bool = True) -> str:
    parts = urlsplit(url)
    if parts.scheme not in ("https", "http"):
        raise UnsafeWebhookURLError("webhook URL must be http(s)")
    if parts.scheme != "https" and not _private_allowed():
        raise UnsafeWebhookURLError("webhook URL must use https")
    if parts.username or parts.password:
        raise UnsafeWebhookURLError("credentials are not allowed in the webhook URL")
    host = parts.hostname
    if not host:
        raise UnsafeWebhookURLError("webhook URL has no host")
    if _private_allowed():
        return url
    try:
        addresses = {ipaddress.ip_address(host)}
    except ValueError:
        if not resolve:
            return url
        try:
            infos = socket.getaddrinfo(host, parts.port or 443, proto=socket.IPPROTO_TCP)
        except socket.gaierror as exc:
            raise UnsafeWebhookURLError("webhook host does not resolve") from exc
        addresses = {ipaddress.ip_address(info[4][0]) for info in infos}
    for address in addresses:
        if (
            address.is_private
            or address.is_loopback
            or address.is_link_local
            or address.is_reserved
            or address.is_multicast
            or address.is_unspecified
        ):
            raise UnsafeWebhookURLError("webhook URL points at a private or reserved address")
    return url


__all__ = ["UnsafeWebhookURLError", "check_url"]
