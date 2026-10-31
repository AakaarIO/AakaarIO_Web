"""Public HTTPS probes pinned to validated DNS answers (no redirects or proxies)."""

import http.client
import ipaddress
import socket
import ssl
from urllib.parse import urlsplit


def public_addresses(hostname):
    addresses = socket.getaddrinfo(hostname, 443, type=socket.SOCK_STREAM)
    if not addresses or any(
        not ipaddress.ip_address(a[4][0]).is_global for a in addresses
    ):
        raise ValueError("HTTPS checks require public DNS addresses")
    return addresses


def probe(url, path, expected_status, release_id):
    parsed = urlsplit(url)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.port not in (443, None)
        or parsed.username
        or parsed.password
    ):
        return False
    addresses = public_addresses(parsed.hostname)

    class PinnedHTTPSConnection(http.client.HTTPSConnection):
        def connect(self):
            raw = socket.create_connection(
                (addresses[0][4][0], 443), timeout=self.timeout
            )
            try:
                self.sock = self._context.wrap_socket(raw, server_hostname=self.host)
            except Exception:
                raw.close()
                raise

    connection = PinnedHTTPSConnection(
        parsed.hostname, timeout=8, context=ssl.create_default_context()
    )
    try:
        connection.request(
            "GET",
            path,
            headers={"User-Agent": "AakaarIO-Readiness/1", "Connection": "close"},
        )
        response = connection.getresponse()
        return (
            response.status == expected_status
            and response.getheader("X-Aakaar-Release") == release_id
        )
    finally:
        connection.close()
