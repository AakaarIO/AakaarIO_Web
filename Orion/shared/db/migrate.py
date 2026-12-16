"""Bring ORION's database up to date, without ever blocking a rollback.

    python -m shared.db.migrate        (what the orion-migrate job runs)

Same as `alembic upgrade head`, with one difference: when the database is
already at a revision this code doesn't know, it is newer than the code.
That happens after a rollback to an older release. Migrations only ever add
tables and columns, so the older code runs fine on the newer schema: the job
says so and exits 0 instead of failing, which would stop every service that
waits for it.
"""

from __future__ import annotations

import asyncio
import logging
import sys

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from shared.config.settings import get_settings

log = logging.getLogger("orion.migrate")


def unknown_revisions(in_db: list[str], script: ScriptDirectory) -> list[str]:
    """The database's revisions that this code has never heard of."""
    unknown = []
    for rev in in_db:
        try:
            if script.get_revision(rev) is None:
                unknown.append(rev)
        except Exception:  # alembic raises when it can't locate the revision
            unknown.append(rev)
    return unknown


async def _revisions_in_db(url: str) -> list[str]:
    engine = create_async_engine(url)
    try:
        async with engine.connect() as conn:
            exists = (
                await conn.execute(text("select to_regclass('alembic_version') is not null"))
            ).scalar()
            if not exists:
                return []
            rows = await conn.execute(text("select version_num from alembic_version"))
            return [str(r[0]) for r in rows]
    finally:
        await engine.dispose()


def main(config_path: str = "alembic.ini") -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    cfg = Config(config_path)
    script = ScriptDirectory.from_config(cfg)
    in_db = asyncio.run(_revisions_in_db(get_settings().database_url))
    ahead = unknown_revisions(in_db, script)
    if ahead:
        log.warning(
            "The database is at %s, newer than this code (latest it knows: %s). "
            "Migrations only add, so this release runs on it as is: nothing to do.",
            ", ".join(ahead),
            ", ".join(script.get_heads()),
        )
        return 0
    command.upgrade(cfg, "head")
    return 0


if __name__ == "__main__":
    sys.exit(main())
