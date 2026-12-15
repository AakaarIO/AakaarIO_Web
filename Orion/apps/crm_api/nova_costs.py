"""What Nova cost, by company and kind of work. For whoever runs the server:

    python -m apps.crm_api.nova_costs [2026-12]

An estimate from token counts. Google's bill is the truth. Prices are US dollars
per million tokens on the paid tier, read from Google's pricing page on 15 Dec
2026; 3.6 Flash is half this until 31 Dec 2026. Check them before relying on this.
"""

from __future__ import annotations

import asyncio
import sys
from datetime import date

from sqlalchemy import select

from apps.crm_api.models.nova import NovaModelUsage, NovaUsage
from apps.crm_api.services.nova import month_start
from shared.db.models.workspace import Workspace
from shared.db.session import dispose_engine, get_sessionmaker

PRICES = {  # (input, output)
    "gemini-3.5-flash-lite": (0.30, 2.50),
    "gemini-3.1-flash-lite": (0.25, 1.50),
    "gemini-3.6-flash": (1.50, 7.50),
    "gemini-4-hydrogen": (1.50, 7.50),
}


def cost(model: str, tokens_in: int, tokens_out: int) -> float | None:
    price = PRICES.get(model)
    return None if price is None else (tokens_in * price[0] + tokens_out * price[1]) / 1_000_000


async def main(month: date) -> None:
    async with get_sessionmaker()() as db:
        rows = (
            await db.execute(
                select(NovaModelUsage, Workspace.name)
                .join(Workspace, Workspace.id == NovaModelUsage.workspace_id)
                .where(NovaModelUsage.month == month)
                .order_by(Workspace.name, NovaModelUsage.job, NovaModelUsage.model)
            )
        ).all()
        counts = await db.execute(
            select(NovaUsage.workspace_id, NovaUsage.questions).where(NovaUsage.month == month)
        )
        asked = {str(ident): n for ident, n in counts}
    print(f"{'Company':26}{'Work':10}{'Model':24}{'Calls':>7}{'Failed':>8}{'In':>11}{'Out':>10}{'USD':>9}")
    totals: dict[str, float] = {}
    for u, name in rows:
        usd = cost(u.model, u.tokens_in, u.tokens_out)
        totals[f"{name[:25]}|{u.workspace_id}"] = totals.get(f"{name[:25]}|{u.workspace_id}", 0) + (usd or 0)
        shown = "no price" if usd is None else f"{usd:.4f}"
        print(f"{name[:25]:26}{u.job:10}{u.model:24}{u.calls:>7}{u.failed:>8}{u.tokens_in:>11,}{u.tokens_out:>10,}{shown:>9}")
    for key, usd in totals.items():
        name, _, ident = key.partition("|")
        n = asked.get(ident, 0)
        each = f", {usd / n:.5f} a question" if n else ""
        print(f"\n{name}: about ${usd:.4f} for {n} questions{each}")
    await dispose_engine()


if __name__ == "__main__":
    asyncio.run(main(date.fromisoformat(f"{sys.argv[1]}-01") if sys.argv[1:] else month_start()))
