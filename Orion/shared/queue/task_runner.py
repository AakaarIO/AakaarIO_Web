"""Bridge between Celery's synchronous task bodies and the async DB layer.

A real worker process has no event loop of its own, so `asyncio.run()` is the
right call there — and that is what every task body used directly.

Under `task_always_eager`, though, the task body does not run in a worker: it
runs inline, in the caller's thread, which in the test suite and in any async
request handler is already inside a running event loop. `asyncio.run()` then
raises `RuntimeError: asyncio.run() cannot be called from a running event
loop`, so every eager test of a Celery-backed feature fails before the task's
own logic is reached.

`run_task_coroutine` picks the right strategy for whichever of those two
worlds it finds itself in. It is deliberately the only place that decision is
made, so a new task cannot get it wrong by copying the wrong entrypoint.

It also owns the engine's lifetime. `shared.db.session.get_engine` caches one
async engine per process, and the asyncpg connections it pools belong to the
event loop that opened them. A Celery worker runs each task under its own
fresh loop, so a pooled connection left over from the previous task fails on
reuse with "got Future attached to a different loop" — the engine is
therefore disposed inside the loop that owns it, at the end of every task.
"""

from __future__ import annotations

import asyncio
from collections.abc import Coroutine
from concurrent.futures import ThreadPoolExecutor
from typing import Any, TypeVar

from shared.db.session import dispose_engine, reset_engine_cache

T = TypeVar("T")


async def _with_engine_cleanup(coro: Coroutine[Any, Any, T]) -> T:
    """Run `coro`, then return this loop's pooled connections before it closes."""
    try:
        return await coro
    finally:
        # Must happen inside this loop: disposing from another one cannot
        # close these connections cleanly.
        await dispose_engine()
        reset_engine_cache()


def run_task_coroutine(coro: Coroutine[Any, Any, T]) -> T:
    """Run `coro` to completion from inside a Celery task body.

    In a worker (no running loop) this is exactly `asyncio.run`. Under eager
    execution it hands the coroutine to a worker thread, which gets a fresh
    loop of its own rather than colliding with the caller's. The calling
    thread blocks either way, which is what a synchronous task body expects.
    """
    wrapped = _with_engine_cleanup(coro)
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(wrapped)

    with ThreadPoolExecutor(max_workers=1, thread_name_prefix="orion-task") as pool:
        return pool.submit(asyncio.run, wrapped).result()


__all__ = ["run_task_coroutine"]
