"""Async engine/session wiring shared by both services.

The engine is created lazily and cached per-process so importing this module
never opens a connection (which would break `alembic` and unit tests that
touch no database).

Pooling is the right default for an API process: one event loop for the
lifetime of the process, so pooled asyncpg connections are always reused on
the loop that opened them. A Celery worker is the opposite — every task runs
under its own fresh `asyncio.run` loop, and the pipeline worker opens further
loops per DAG node — and an asyncpg connection handed to a different loop
than it was created on fails with "got Future attached to a different loop".
`disable_pooling()` therefore switches the engine to `NullPool` for worker
processes, where a connection is opened and closed within one loop and can
never outlive it. `shared.queue.celery_app` calls it from Celery's own
worker-init signal, so no worker has to remember to.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from functools import lru_cache

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import NullPool

from shared.config.settings import get_settings

#: Set by `disable_pooling()`; read only when an engine is constructed.
_pooling_disabled = False


def disable_pooling() -> None:
    """Build every subsequent engine with `NullPool` (see module docstring).

    Safe to call more than once, and it drops any engine already cached so a
    pooled one built during import cannot linger in a worker.
    """
    global _pooling_disabled
    _pooling_disabled = True
    reset_engine_cache()


@lru_cache(maxsize=1)
def get_engine() -> AsyncEngine:
    settings = get_settings()
    if _pooling_disabled:
        return create_async_engine(
            settings.database_url,
            echo=settings.db_echo,
            poolclass=NullPool,
        )
    return create_async_engine(
        settings.database_url,
        echo=settings.db_echo,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        pool_pre_ping=True,
    )


@lru_cache(maxsize=1)
def get_sessionmaker() -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(
        bind=get_engine(),
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )


async def get_session() -> AsyncIterator[AsyncSession]:
    """FastAPI dependency yielding a request-scoped session.

    One transaction per request: commit on a clean return, roll back on any
    exception. Services therefore never need to manage transactions
    themselves, and a handler that raises cannot leave a partial write.

    Declare it with `Depends(get_session, scope="function")`. FastAPI's default
    "request" scope runs the code after `yield` — the commit — only after the
    response has been sent, so a client re-reading straight away saw the old
    data (BUG-006), and a failed commit was reported as success.
    """
    session_factory = get_sessionmaker()
    async with session_factory() as session:
        try:
            yield session
        except Exception:
            await session.rollback()
            raise
        else:
            await session.commit()


async def dispose_engine() -> None:
    """Close pooled connections. Called on application shutdown."""
    if get_engine.cache_info().currsize:
        await get_engine().dispose()


def reset_engine_cache() -> None:
    """Drop cached engine/sessionmaker so new settings take effect (tests)."""
    get_engine.cache_clear()
    get_sessionmaker.cache_clear()


__all__ = [
    "disable_pooling",
    "dispose_engine",
    "get_engine",
    "get_session",
    "get_sessionmaker",
    "reset_engine_cache",
]
