#!/usr/bin/env python3
"""Point aakaario.com at the server through Porkbun's API, and back again.

    dns.py check                     read-only: save and show the current records
    dns.py cutover <ip>              show what would change
    dns.py cutover <ip> --yes        change it (saves a backup first)
    dns.py restore <backup> --yes    put the website records back from a backup

Only the website's records are touched: the apex A/AAAA/ALIAS/CNAME and www.
Mail, TXT and NS records are never changed. Keys come from
~/.config/aakaario/porkbun.env (PORKBUN_API_KEY, PORKBUN_SECRET_KEY).
"""
from __future__ import annotations

import argparse
import ipaddress
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

DOMAIN = "aakaario.com"
API = "https://api.porkbun.com/api/json/v3"
KEYS = Path.home() / ".config/aakaario/porkbun.env"
BACKUPS = Path.home() / ".config/aakaario/dns-backups"
WEB_TYPES = {"A", "AAAA", "ALIAS", "CNAME"}
TTL = "600"


def web_records(records: list[dict]) -> list[dict]:
    """The records that decide where the website goes."""
    return [r for r in records if r["type"] in WEB_TYPES and r["name"] in (DOMAIN, f"www.{DOMAIN}")]


def plan(records: list[dict], ip: str) -> tuple[list[dict], list[dict]]:
    """What to delete and create so the apex and www both resolve to `ip` alone."""
    delete, create = [], []
    for name, sub in ((DOMAIN, ""), (f"www.{DOMAIN}", "www")):
        current = [r for r in web_records(records) if r["name"] == name]
        if not any(r["type"] == "A" and r["content"] == ip for r in current):
            create.append({"name": sub, "type": "A", "content": ip, "ttl": TTL})
        delete += [r for r in current if not (r["type"] == "A" and r["content"] == ip)]
    return delete, create


def restore_plan(current: list[dict], backup: list[dict]) -> tuple[list[dict], list[dict]]:
    """What to delete and create so the website records match the backup again."""
    create = []
    for r in web_records(backup):
        sub = "" if r["name"] == DOMAIN else "www"
        create.append({"name": sub, "type": r["type"], "content": r["content"], "ttl": r.get("ttl") or TTL})
    return web_records(current), create


def warnings_for(records: list[dict], forwards: list[dict]) -> list[str]:
    out = []
    for r in records:
        if r["type"] == "CAA" and "letsencrypt" not in r["content"]:
            out.append(f"CAA record may block the HTTPS certificate: {r['content']}")
    for f in forwards:
        if f.get("subdomain", "") in ("", "www"):
            out.append(f"URL forward on '{f.get('subdomain') or DOMAIN}' to {f.get('location')} competes with the site: remove it first")
    return out


def keys() -> dict:
    try:
        lines = KEYS.read_text().splitlines()
    except FileNotFoundError:
        sys.exit(f"No key file at {KEYS}")
    values = dict(line.strip().split("=", 1) for line in lines if "=" in line and not line.startswith("#"))
    try:
        return {"X-API-Key": values["PORKBUN_API_KEY"].strip(), "X-Secret-API-Key": values["PORKBUN_SECRET_KEY"].strip()}
    except KeyError as missing:
        sys.exit(f"{missing} is missing from {KEYS}")


def call(path: str, body: dict | None = None) -> dict:
    data = json.dumps(body or {}).encode()
    headers = {**keys(), "Content-Type": "application/json", "User-Agent": "aakaario-deploy"}
    request = urllib.request.Request(f"{API}/{path}", data=data, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            out = json.load(response)
    except urllib.error.HTTPError as e:
        sys.exit(f"Porkbun refused {path}: {e.code} {e.read().decode(errors='replace')[:300]}")
    if out.get("status") != "SUCCESS":
        sys.exit(f"Porkbun refused {path}: {out.get('message', out)}")
    for warning in out.get("warnings") or []:
        print(f"Porkbun warns: {warning}")
    return out


def fetch() -> tuple[list[dict], list[dict]]:
    records = call(f"dns/retrieve/{DOMAIN}")["records"]
    forwards = call(f"domain/getUrlForwarding/{DOMAIN}").get("forwards") or []
    return records, forwards


def save(records: list[dict], forwards: list[dict]) -> Path:
    BACKUPS.mkdir(parents=True, exist_ok=True)
    path = BACKUPS / f"{DOMAIN}-{time.strftime('%Y%m%d-%H%M%S')}.json"
    path.write_text(json.dumps({"records": records, "forwards": forwards}, indent=2))
    path.chmod(0o600)
    return path


def show(delete: list[dict], create: list[dict]) -> None:
    for r in delete:
        print(f"  remove  {r['type']:6} {r['name']} -> {r['content']}")
    for r in create:
        print(f"  add     {r['type']:6} {r['name'] or DOMAIN} -> {r['content']}")
    if not delete and not create:
        print("  nothing to change")


def apply(delete: list[dict], create: list[dict]) -> None:
    for r in delete:
        call(f"dns/delete/{DOMAIN}/{r['id']}")
    for r in create:
        call(f"dns/create/{DOMAIN}", r)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("check")
    cutover = sub.add_parser("cutover")
    cutover.add_argument("ip")
    cutover.add_argument("--yes", action="store_true")
    restore = sub.add_parser("restore")
    restore.add_argument("backup")
    restore.add_argument("--yes", action="store_true")
    args = parser.parse_args()

    records, forwards = fetch()
    warnings = warnings_for(records, forwards)
    if args.command == "check":
        for r in records:
            print(f"  {r['type']:6} {r['name']} -> {r['content'][:70]}")
        for f in forwards:
            print(f"  FORWARD {f.get('subdomain') or DOMAIN} -> {f.get('location')} ({f.get('type')})")
        print(f"Saved to {save(records, forwards)}")
    elif args.command == "cutover":
        if not ipaddress.ip_address(args.ip).is_global or ipaddress.ip_address(args.ip).version != 4:
            sys.exit(f"{args.ip} isn't a public IPv4 address")
        delete, create = plan(records, args.ip)
        show(delete, create)
        if args.yes:
            if warnings:
                sys.exit("Not changing anything:\n  " + "\n  ".join(warnings))
            print(f"Backup: {save(records, forwards)}")
            apply(delete, create)
            print("Done. Mail and TXT records were not touched.")
    else:
        delete, create = restore_plan(records, json.loads(Path(args.backup).read_text())["records"])
        show(delete, create)
        if args.yes:
            print(f"Backup: {save(records, forwards)}")
            apply(delete, create)
            print("Restored.")
    for warning in warnings:
        print(f"WARNING: {warning}")
    if args.command != "check" and not args.yes:
        print("Nothing changed. Add --yes to apply.")


if __name__ == "__main__":
    main()
