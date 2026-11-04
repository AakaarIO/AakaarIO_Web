# migrations/env.py — Alembic environment.
# Every model module is imported here so autogenerate sees all tables; the URL
# is DATABASE_URI from app/core/config.py, so migrations always target the
# same database the app uses.

from logging.config import fileConfig

from alembic import context
from sqlmodel import SQLModel

from app.core.migrate import MODEL_MODULES, import_models
from app.core.config import DATABASE_URI

config = context.config
if config.config_file_name is not None and not config.attributes.get("quiet"):
    fileConfig(config.config_file_name, disable_existing_loggers=False)

import_models()
target_metadata = SQLModel.metadata
_ = MODEL_MODULES


def run_migrations_offline() -> None:
    context.configure(url=DATABASE_URI, target_metadata=target_metadata, literal_binds=True,
                      dialect_opts={"paramstyle": "named"}, render_as_batch=True)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    connection = config.attributes.get("connection")
    if connection is None:
        from app.models import engine

        with engine.connect() as conn:
            _run(conn)
    else:
        _run(connection)


def _run(connection) -> None:
    # render_as_batch: SQLite can't ALTER most things in place; batch mode
    # rebuilds the table so the same revision works on SQLite and Postgres.
    context.configure(connection=connection, target_metadata=target_metadata, render_as_batch=True,
                      compare_type=True)
    with context.begin_transaction():
        context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
