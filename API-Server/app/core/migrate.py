# app/core/migrate.py
# Schema management (P2). Alembic owns the schema; SQLModel.metadata.create_all
# is no longer called by the app.
#
#   python -m app.core.migrate        # what a deploy's pre-start job runs
#
# Databases created before migrations existed (by create_all) may hold some or
# all of the baseline tables; the baseline revision only creates what is
# missing, so every database simply upgrades from wherever it is.

import logging
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import inspect

from app.core.config import DATABASE_URI, ROOT_DIR, database_file_path

log = logging.getLogger("aakaario.migrate")




def _config() -> Config:
    cfg = Config(str(Path(ROOT_DIR) / "alembic.ini"))
    cfg.set_main_option("script_location", str(Path(ROOT_DIR) / "migrations"))
    cfg.set_main_option("sqlalchemy.url", DATABASE_URI)
    return cfg


def migrate() -> None:
    from os import makedirs
    from os.path import dirname

    from app.models import engine

    db_path = database_file_path()
    if db_path:
        makedirs(dirname(db_path) or ".", exist_ok=True)

    tables = set(inspect(engine).get_table_names())
    if tables and "alembic_version" not in tables:
        log.info("pre-migration database detected; upgrading it in place")
    command.upgrade(_config(), "head")


if __name__ == "__main__":  # pragma: no cover
    logging.basicConfig(level=logging.INFO)
    migrate()
    print("database is at head")
