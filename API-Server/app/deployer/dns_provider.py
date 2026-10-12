"""DNS provider boundary. Only an approved plan may write external records.

Cloudflare API references:
https://developers.cloudflare.com/api/resources/zones/methods/list/
https://developers.cloudflare.com/api/resources/dns/subresources/records/methods/create/
"""

import re
from typing import Protocol

import httpx
from sqlmodel import Session, select

from .models import DNSConnection, DNSChange, Domain
from .security import decrypt
from .service import audit


class DNSProviderError(Exception):
    pass


class DNSAdapter(Protocol):
    def zones(self) -> list: ...
    def records(self, zone: str, hostname: str) -> list: ...
    def create(self, zone: str, record: dict) -> None: ...


class CloudflareDNS:
    def __init__(self, token):
        self.token = token

    def request(self, method, path, *, params=None, body=None):
        # No caller-controlled host, redirects, proxy environment or provider errors in output.
        try:
            with httpx.Client(
                timeout=15, follow_redirects=False, trust_env=False
            ) as client:
                response = client.request(
                    method,
                    "https://api.cloudflare.com/client/v4" + path,
                    headers={"Authorization": "Bearer " + self.token},
                    params=params,
                    json=body,
                )
                data = response.json()
            if response.status_code >= 400 or not data.get("success"):
                raise DNSProviderError(
                    "Cloudflare rejected the request; check scoped Zone Read and DNS Edit permissions"
                )
            return data
        except (httpx.HTTPError, ValueError, TypeError) as exc:
            raise DNSProviderError(
                "Cloudflare is unavailable or returned an invalid response"
            ) from exc

    def zones(self):
        rows = []
        for page in range(1, 21):
            data = self.request(
                "GET",
                "/zones",
                params={"per_page": 50, "page": page, "status": "active"},
            )
            rows.extend({"id": r["id"], "name": r["name"]} for r in data["result"])
            if page >= data.get("result_info", {}).get("total_pages", 1):
                return rows
        raise DNSProviderError(
            "Token exposes too many zones; scope it to the required zone"
        )

    def records(self, zone, hostname):
        if not re.fullmatch(r"[a-fA-F0-9]{32}", zone):
            raise DNSProviderError("Invalid Cloudflare zone identifier")
        data = self.request(
            "GET",
            f"/zones/{zone}/dns_records",
            params={"name": hostname, "per_page": 100},
        )
        if data.get("result_info", {}).get("total_count", 0) > 100:
            raise DNSProviderError(
                "Too many records at this hostname; use manual DNS configuration"
            )
        return data["result"]

    def create(self, zone, record):
        body = {
            "type": record["type"],
            "name": record["name"],
            "content": record["value"],
            "ttl": 300,
        }
        if record["type"] == "CNAME":
            body["proxied"] = False
        self.request("POST", f"/zones/{zone}/dns_records", body=body)


def adapter(connection, settings):
    if connection.provider != "cloudflare":
        raise DNSProviderError(
            "This DNS provider is not supported; configure records manually"
        )
    return CloudflareDNS(decrypt(connection.ciphertext, settings.key)["token"])


def check_record(existing, desired):
    """Never replace an existing record, including records created outside this platform."""
    for row in existing:
        if row["type"] == desired["type"] and str(row["content"]).strip('"').rstrip(
            "."
        ) == desired["value"].rstrip("."):
            if row.get("proxied"):
                raise DNSProviderError(
                    "Existing record is proxied; turn proxying off manually to verify origin TLS"
                )
            return "keep"
    if any(row["type"] == "CNAME" for row in existing) or (
        desired["type"] == "CNAME" and existing
    ):
        raise DNSProviderError(
            "Existing DNS records conflict; no records were overwritten. Resolve the conflict manually"
        )
    return "create"


def reconcile_dns(engine, settings):
    """Single-worker durable queue; repeated execution is safe after partial success."""
    with Session(engine) as session:
        jobs = session.exec(
            select(DNSChange).where(DNSChange.status.in_(["queued", "applying"]))
        ).all()
        for job in jobs:
            connection = session.get(DNSConnection, job.application_id)
            domain = session.get(Domain, job.domain_id)
            if (
                not connection
                or connection.version != job.connection_version
                or not domain
                or domain.status == "removing"
            ):
                job.status, job.diagnostic = (
                    "failed",
                    "Connection or domain changed; review a new plan",
                )
                session.add(job)
                session.commit()
                continue
            try:
                provider = adapter(connection, settings)
                # Read every affected hostname before the first mutation.
                actions = [
                    (
                        record,
                        check_record(
                            provider.records(job.zone_id, record["name"]), record
                        ),
                    )
                    for record in job.records
                ]
                job.status = "applying"
                session.add(job)
                session.commit()
                for record, action in actions:
                    if action == "create":
                        provider.create(job.zone_id, record)
                        audit(
                            session,
                            job.application_id,
                            "dns-worker",
                            "dns_record_created",
                            record["type"] + "/" + record["name"],
                        )
                        session.commit()
                job.status, job.diagnostic = (
                    "applied",
                    "Records applied. Waiting for public DNS and TLS verification",
                )
                domain.status, domain.checked_at = "checking", None
                session.add(domain)
            except DNSProviderError as exc:
                job.status, job.diagnostic = "failed", str(exc)
            audit(
                session,
                job.application_id,
                "dns-worker",
                "dns_plan_" + job.status,
                job.id,
            )
            session.add(job)
            session.commit()
