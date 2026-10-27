"""Alembic environment.

The database URL comes from `Settings`, not alembic.ini, so there is exactly
one source of truth. Online migrations run through the async engine.
"""

from __future__ import annotations

import asyncio
from logging.config import fileConfig

from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import async_engine_from_config
from sqlalchemy.pool import NullPool

# Importing every model package populates Base.metadata for autogenerate.
import apps.crm_api.models
import apps.databelt_api.models  # noqa: F401
from alembic import context
from shared.config.settings import get_settings
from shared.db.models import Base

config = context.config

if config.config_file_name is not None:
    # `disable_existing_loggers` defaults to True, which would switch off every
    # logger already created — including the application's own `orion.*` ones.
    # Harmless when `alembic` owns the process, silently destructive when a
    # migration is run in-process (the test suite does this on every session,
    # and it left notification/audit logging dead for the rest of the run).
    fileConfig(config.config_file_name, disable_existing_loggers=False)

target_metadata = Base.metadata

config.set_main_option("sqlalchemy.url", get_settings().database_url)


def _configure(connection: Connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        # Catch type-only changes (e.g. String(100) -> String(200)) that would
        # otherwise be silently missed by autogenerate.
        compare_type=True,
        compare_server_default=True,
        render_as_batch=False,
    )


def run_migrations_offline() -> None:
    context.configure(
        url=get_settings().database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def _do_run_migrations(connection: Connection) -> None:
    _configure(connection)
    with context.begin_transaction():
        context.run_migrations()


async def run_migrations_online() -> None:
    connectable = async_engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=NullPool,
    )
    async with connectable.connect() as connection:
        await connection.run_sync(_do_run_migrations)
    await connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    asyncio.run(run_migrations_online())
