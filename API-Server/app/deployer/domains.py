"""DNS ownership and routing checks; TLS status only after certificate verification."""

import socket
import ssl
from datetime import datetime

import dns.resolver
from .http_checks import public_addresses


def verify_dns(domain, settings):
    expected = f"{domain.application_id}-production.{settings.domain}"
    try:
        resolver = dns.resolver.Resolver()
        resolver.lifetime = 5
        records = resolver.resolve("_aakaar." + domain.hostname, "TXT")
        tokens = [b"".join(answer.strings).decode() for answer in records]
        if "aakaar-verification=" + domain.token not in tokens:
            return False, "Ownership TXT record does not match"
        cnames = resolver.resolve(domain.hostname, "CNAME")
        if expected not in [
            str(answer.target).rstrip(".").lower() for answer in cnames
        ]:
            return False, "CNAME must point to " + expected
    except (dns.exception.DNSException, UnicodeError):
        return (
            False,
            "DNS records are unavailable; check propagation, TXT ownership and CNAME routing",
        )
    return True, "DNS ownership and routing verified; TLS provisioning is pending"


def inspect_certificate(hostname):
    # Only call for DNS-verified domains; reject private addresses even if DNS was rebound.
    addresses = public_addresses(hostname)
    # Pin the resolved address for the connection while retaining hostname validation/SNI.
    with socket.create_connection((addresses[0][4][0], 443), timeout=5) as raw:
        with ssl.create_default_context().wrap_socket(
            raw, server_hostname=hostname
        ) as tls:
            cert = tls.getpeercert()
    return datetime.strptime(cert["notAfter"], "%b %d %H:%M:%S %Y %Z")
