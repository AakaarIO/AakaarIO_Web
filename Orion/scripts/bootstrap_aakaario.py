"""Connect a local ORION to AakaarIO's event stream (docs/AAKAARIO_INTEGRATION.md §2.2).

    python -m scripts.bootstrap_aakaario --write-env
    python -m scripts.bootstrap_aakaario --email you@company.com --write-env   # + a login for the team

Creates (once) the "AakaarIO" workspace, where every AakaarIO sign-up, plan,
build and deploy becomes a lead / deal / task, and a WRITE-scoped API key the
AakaarIO outbox relay uses for POST /api/v1/ingest/events. With --email it
also makes that person an admin of the workspace (the password is asked for,
never taken from the command line). Re-running reuses the workspace and the
login; a key is only minted when none is configured yet, or with --rotate.

--write-env stores ORION_AAKAARIO_WORKSPACE_ID in Orion/.env and
ORION_INGEST_URL / ORION_INGEST_API_KEY in API-Server/.env. Without it the
values are printed. Restart both APIs afterwards.
"""

from __future__ import annotations

import argparse
import asyncio
import getpass
import re
from pathlib import Path

from sqlalchemy import select

from shared.auth_rbac.api_key_service import ApiKeyService
from shared.auth_rbac.permissions import sync_catalog
from shared.auth_rbac.repository import RoleRepository
from shared.bootstrap import ADMIN_ROLE, bootstrap
from shared.db.models.api_key import ApiKey, ApiKeyScope
from shared.db.models.workspace import Workspace
from shared.db.session import get_sessionmaker

SLUG = "aakaario"
KEY_NAME = "aakaario-outbox-relay"
ROOT = Path(__file__).resolve().parents[2]
ORION_ENV = ROOT / "Orion" / ".env"
API_ENV = ROOT / "API-Server" / ".env"


def set_env(path: Path, values: dict[str, str]) -> None:
    """Replace or append KEY=value lines, keeping everything else as it is."""
    text = path.read_text() if path.exists() else ""
    for key, value in values.items():
        line = f"{key}={value}"
        if re.search(rf"^{key}=.*$", text, flags=re.M):
            text = re.sub(rf"^{key}=.*$", lambda _m: line, text, flags=re.M)
        else:
            text = text.rstrip("\n") + ("\n" if text else "") + line + "\n"
    path.write_text(text)


def current_env(path: Path, key: str) -> str:
    if not path.exists():
        return ""
    m = re.search(rf"^{key}=(.*)$", path.read_text(), flags=re.M)
    return m.group(1).strip().strip('"').strip("'") if m else ""


async def run(args: argparse.Namespace) -> None:
    async with get_sessionmaker()() as session:
        if args.email:
            password = getpass.getpass(f"Password for {args.email} (ORION login, 12+ characters): ")
            res = await bootstrap(session, workspace_name="AakaarIO", slug=SLUG, email=args.email,
                                  full_name=args.name or args.email.split("@")[0], password=password)
            ws_id = res.workspace_id
            print(f"workspace AakaarIO ({'created' if res.created_workspace else 'exists'}), "
                  f"admin {res.email} ({'created' if res.created_user else 'exists'})")
        else:
            ws = (await session.execute(select(Workspace).where(Workspace.slug == SLUG))).scalars().first()
            if ws is None:
                ws = Workspace(name="AakaarIO", slug=SLUG)
                session.add(ws)
                await session.flush()
                print("workspace AakaarIO created")
            else:
                print("workspace AakaarIO exists")
            ws_id = ws.id
            await sync_catalog(session)
            roles = RoleRepository(session, ws_id)
            if await roles.get_by_name(ADMIN_ROLE) is None:  # ready for a login added later with --email
                await roles.create(name=ADMIN_ROLE, description="Every permission in the catalog")

        key = ""
        have_key = bool(current_env(API_ENV, "ORION_INGEST_API_KEY"))
        existing = (await session.execute(select(ApiKey).where(ApiKey.workspace_id == ws_id, ApiKey.name == KEY_NAME,
                                                                ApiKey.is_active.is_(True)))).scalars().all()
        if args.rotate or not have_key or not existing:
            svc = ApiKeyService(session, ws_id)
            for old in existing:
                await svc.revoke(old.id, actor_id=None)
            created = await svc.create(name=KEY_NAME, scope=ApiKeyScope.WRITE, rate_limit_per_minute=1200, actor_id=None)
            key = created.plaintext_key
            print("ingest key minted" + (f" ({len(existing)} old key(s) revoked)" if existing else ""))
        else:
            print("ingest key already configured (use --rotate for a new one)")
        await session.commit()

    values_orion = {"ORION_AAKAARIO_WORKSPACE_ID": str(ws_id)}
    values_api = {"ORION_INGEST_URL": args.ingest_url, **({"ORION_INGEST_API_KEY": key} if key else {})}
    if args.write_env:
        set_env(ORION_ENV, values_orion)
        set_env(API_ENV, values_api)
        print(f"wrote {', '.join(values_orion)} to {ORION_ENV}")
        print(f"wrote {', '.join(values_api)} to {API_ENV}")
        print("restart the ORION APIs and the AakaarIO API to pick them up")
    else:
        print("\n# Orion/.env")
        for k, v in values_orion.items():
            print(f"{k}={v}")
        print("\n# API-Server/.env")
        for k, v in values_api.items():
            print(f"{k}={v}")
        if key:
            print("\nThe key is shown only once. Keep it out of git and chat.")


def main() -> None:
    p = argparse.ArgumentParser(description="Connect ORION to AakaarIO's event stream")
    p.add_argument("--email", help="also make this person an admin of the AakaarIO workspace")
    p.add_argument("--name", help="their full name (default: the email's local part)")
    p.add_argument("--ingest-url", default="http://localhost:8101/api/v1/ingest/events")
    p.add_argument("--rotate", action="store_true", help="revoke the current ingest key and mint a new one")
    p.add_argument("--write-env", action="store_true", help="store the values in Orion/.env and API-Server/.env")
    asyncio.run(run(p.parse_args()))


if __name__ == "__main__":
    main()
