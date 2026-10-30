# app/ace/db.py
# ACE shares the billing service's engine, so the ledger, the wallets and the
# billing accounts always live in one database (and tests that point billing at
# a throwaway database point ACE there too).

from __future__ import annotations

import threading

from sqlmodel import Session

_lock = threading.Lock()


def engine():
    from app.billing import service

    return service.engine


def ensure_ready(bind=None) -> None:
    """Tables, ledger columns, the append-only guard and the seed — once per engine."""
    bind = bind or engine()
    # Marked on the engine object itself: an id() can be reused by a new engine
    # once an old one is freed, which would skip preparing the new database.
    if getattr(bind, "_ace_ready", False):
        return
    with _lock:
        if getattr(bind, "_ace_ready", False):
            return
        from .migrate import migrate

        migrate(bind)
        bind._ace_ready = True


def session() -> Session:
    ensure_ready()
    return Session(engine(), expire_on_commit=False)
