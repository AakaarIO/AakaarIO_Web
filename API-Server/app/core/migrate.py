# app/core/migrate.py
# Schema management. Alembic owns the schema: the app no longer builds tables
# with SQLModel.metadata.create_all at start-up.
#
#   uv run python -m app.core.migrate     # upgrade to the latest revision
#
# Start-up runs the same upgrade when DB_AUTO_MIGRATE is on (the default
# outside production), so local development needs no extra step. Production
# runs it once as a pre-start job and sets DB_AUTO_MIGRATE=0, so N replicas
# never race to migrate.
#
# Databases created before migrations existed (by create_all) are upgraded in
# place: the baseline revision creates only the tables that are missing and
# adds missing columns to the ones that exist.

import importlib
import logging
import os
from pathlib import Path

log = logging.getLogger("aakaario.migrate")

# Every module that defines tables (table=True). A new model module goes here.
MODEL_MODULES = (
    "app.models.user",
    "app.models.pipeline",
    "app.models.canvas_room",
    "app.models.integration",
    "app.ace.models",
    "app.billing.models",
    "app.catalog.models",
    "app.deployer.models",
    "app.maintenance.models",
    "app.sitehost.models",
)

API_ROOT = Path(__file__).resolve().parents[2]


def import_models() -> None:
    for name in MODEL_MODULES:
        importlib.import_module(name)


def _config():
    from alembic.config import Config

    cfg = Config(str(API_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(API_ROOT / "migrations"))
    cfg.attributes["quiet"] = True
    return cfg


def auto_migrate_enabled() -> bool:
    raw = (os.getenv("DB_AUTO_MIGRATE") or "").strip().lower()
    if raw:
        return raw in ("1", "true", "yes", "on")
    return (os.getenv("APP_ENV") or "development").strip().lower() != "production"


def migrate(engine=None) -> str:
    """Upgrade the database to head. Returns the revision it ends at."""
    from alembic import command
    from alembic.runtime.migration import MigrationContext
    from os import makedirs
    from os.path import dirname

    from app.core.config import database_file_path

    if engine is None:
        from app.models import engine

    db_path = database_file_path()
    if db_path:
        makedirs(dirname(db_path) or ".", exist_ok=True)

    cfg = _config()
    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "head")
        return MigrationContext.configure(conn).get_current_revision() or ""


if __name__ == "__main__":  # pragma: no cover
    logging.basicConfig(level=logging.INFO)
    print("database is at", migrate())
