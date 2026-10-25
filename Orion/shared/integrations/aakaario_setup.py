"""One-time wiring of Orion to AakaarIO (docs/AAKAARIO_INTEGRATION.md).

    python -m shared.integrations.aakaario_setup \\
        --admin-email ops@aakaar.io --admin-password '...' \\
        --webhook-url https://app.aakaar.io/api/v1/app/orion/webhooks

Creates (idempotently, except for the API key, which is new every run) the
internal "AakaarIO" workspace that AakaarIO's own customer events land in, a
WRITE-scoped API key for AakaarIO's outbox relay, and a webhook subscription
that carries Maintenance signals back to AakaarIO. Prints the environment
values to put into each side's secret store. Secrets are printed once and
never stored in clear anywhere else.
"""

from __future__ import annotations

import argparse
import asyncio
import sys

from sqlalchemy import select

from shared.auth_rbac.api_key_service import ApiKeyService
from shared.bootstrap import bootstrap
from shared.db.models.api_key import ApiKeyScope
from shared.db.models.webhook import WebhookSubscription
from shared.db.session import get_sessionmaker
from shared.webhooks.service import WebhookService

MAINTENANCE_SIGNALS = [
    "customer.health_dropped",
    "customer.escalation_streak",
    "deal.stalled",
    "deal.won",
    "lead.converted",
]


async def _run(args: argparse.Namespace) -> int:
    async with get_sessionmaker()() as session:
        result = await bootstrap(
            session,
            workspace_name="AakaarIO",
            slug="aakaario",
            email=args.admin_email,
            full_name="AakaarIO Operations",
            password=args.admin_password,
        )
        created = await ApiKeyService(session, result.workspace_id).create(
            name="aakaario-outbox-relay",
            scope=ApiKeyScope.WRITE,
            rate_limit_per_minute=args.rate_limit,
            actor_id=result.user_id,
        )

        secret = None
        if args.webhook_url:
            existing = (
                (
                    await session.execute(
                        select(WebhookSubscription).where(
                            WebhookSubscription.workspace_id == result.workspace_id,
                            WebhookSubscription.url == args.webhook_url,
                        )
                    )
                )
                .scalars()
                .first()
            )
            subscription = existing or await WebhookService(session, result.workspace_id).create(
                url=args.webhook_url, event_types=MAINTENANCE_SIGNALS, actor_id=result.user_id
            )
            secret = subscription.secret
        await session.commit()

    print("# ── Orion (.env) ─────────────────────────────────────────")
    print(f"ORION_AAKAARIO_WORKSPACE_ID={result.workspace_id}")
    print("# ── AakaarIO API-Server (.env / secret store) ────────────")
    print(f"ORION_INGEST_API_KEY={created.plaintext_key}")
    if secret:
        print(f"ORION_WEBHOOK_SECRET={secret}")
    print()
    print(f"# Internal workspace admin: {args.admin_email}")
    print(f"# Workspace id: {result.workspace_id}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Wire Orion to AakaarIO.")
    parser.add_argument("--admin-email", required=True)
    parser.add_argument("--admin-password", required=True)
    parser.add_argument(
        "--webhook-url",
        default=None,
        help="AakaarIO's /api/v1/app/orion/webhooks URL (Maintenance signals)",
    )
    parser.add_argument("--rate-limit", type=int, default=6000, help="Relay requests per minute")
    args = parser.parse_args(argv)
    if len(args.admin_password) < 8:
        parser.error("--admin-password must be at least 8 characters")
    return asyncio.run(_run(args))


if __name__ == "__main__":
    sys.exit(main())
