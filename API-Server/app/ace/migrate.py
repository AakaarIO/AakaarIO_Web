# app/ace/migrate.py
# Schema upkeep for ACE, in the codebase's style (no Alembic): new tables come
# from SQLModel.metadata.create_all; these functions add what create_all can't —
# new columns on the existing ledger, its unique index, the append-only guard —
# and seed the price book. Every step is additive and safe to run on each start.

from __future__ import annotations

import logging

from sqlalchemy import inspect, text
from sqlmodel import Session, select

log = logging.getLogger("aakaario.ace.migrate")

_LEDGER = "billing_credit_events"
_LEDGER_COLUMNS = {
    "wallet_id": "VARCHAR(40)",
    "reservation_id": "VARCHAR(40)",
    "reserved_delta": "INTEGER NOT NULL DEFAULT 0",
    "balance_after": "INTEGER",
    "reserved_after": "INTEGER",
    "idempotency_key": "VARCHAR(120)",
    "reference_id": "VARCHAR(120)",
    "meta": "JSON",
}

_SQLITE_GUARD = [
    f"""CREATE TRIGGER IF NOT EXISTS {_LEDGER}_no_update BEFORE UPDATE ON {_LEDGER}
        BEGIN SELECT RAISE(ABORT, 'The credit ledger is append-only. UPDATE not permitted.'); END;""",
    f"""CREATE TRIGGER IF NOT EXISTS {_LEDGER}_no_delete BEFORE DELETE ON {_LEDGER}
        BEGIN SELECT RAISE(ABORT, 'The credit ledger is append-only. DELETE not permitted.'); END;""",
]
_PG_GUARD = f"""
CREATE OR REPLACE FUNCTION ace_ledger_append_only() RETURNS TRIGGER AS $$
BEGIN RAISE EXCEPTION 'The credit ledger is append-only. UPDATE/DELETE not permitted.'; RETURN NULL; END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS {_LEDGER}_append_only ON {_LEDGER};
CREATE TRIGGER {_LEDGER}_append_only BEFORE UPDATE OR DELETE ON {_LEDGER}
FOR EACH ROW EXECUTE FUNCTION ace_ledger_append_only();
"""


def migrate_ledger(bind) -> list[str]:
    """Add ACE's columns to an existing ledger. Returns the columns added."""
    insp = inspect(bind)
    if not insp.has_table(_LEDGER):
        return []
    have = {c["name"] for c in insp.get_columns(_LEDGER)}
    added = []
    for name, ddl in _LEDGER_COLUMNS.items():
        if name not in have:
            ddl = ddl.replace("JSON", "JSONB") if bind.dialect.name == "postgresql" and ddl == "JSON" else ddl
            with bind.begin() as conn:
                conn.execute(text(f"ALTER TABLE {_LEDGER} ADD COLUMN {name} {ddl}"))
            added.append(name)
    with bind.begin() as conn:
        conn.execute(text(f"CREATE UNIQUE INDEX IF NOT EXISTS ix_{_LEDGER}_idempotency ON {_LEDGER} (idempotency_key)"))
        conn.execute(text(f"CREATE INDEX IF NOT EXISTS ix_{_LEDGER}_task ON {_LEDGER} (task_id)"))
    return added


_INVOCATION = "ace_invocations"
_INVOCATION_COLUMNS = {
    "category": "VARCHAR(12) NOT NULL DEFAULT 'MODEL'",
    "absorbed": "BOOLEAN NOT NULL DEFAULT FALSE",
    "retry_reason": "VARCHAR(48) NOT NULL DEFAULT ''",
}


def migrate_invocations(bind) -> list[str]:
    """Usage categories and absorbed-retry flags on an existing ace_invocations."""
    insp = inspect(bind)
    if not insp.has_table(_INVOCATION):
        return []
    have = {c["name"] for c in insp.get_columns(_INVOCATION)}
    added = []
    for name, ddl in _INVOCATION_COLUMNS.items():
        if name not in have:
            if bind.dialect.name == "sqlite":
                ddl = ddl.replace("DEFAULT FALSE", "DEFAULT 0")
            with bind.begin() as conn:
                conn.execute(text(f"ALTER TABLE {_INVOCATION} ADD COLUMN {name} {ddl}"))
            added.append(name)
    return added


def install_ledger_guard(bind) -> bool:
    """The ledger can only be appended to — enforced by the database, not by convention."""
    try:
        with bind.begin() as conn:
            if bind.dialect.name == "postgresql":
                conn.execute(text(_PG_GUARD))
            elif bind.dialect.name == "sqlite":
                for stmt in _SQLITE_GUARD:
                    conn.execute(text(stmt))
            else:
                return False
        return True
    except Exception as e:  # noqa: BLE001 — never block startup on this
        log.error("could not install the ledger append-only guard: %s", e)
        return False


def seed(bind) -> None:
    """Insert the initial price book, FX and credit policy, once. Values are the
    brief's PLANNING ASSUMPTIONS (verified=False), not confirmed vendor prices."""
    from .models import CreditPolicy, FxRate, ModelPrice
    from .seed import FX, MODEL_PRICES, POLICY

    with Session(bind) as s:
        # Additive: a model the seed knows but the book lacks is added (so a
        # database seeded earlier also gets prices for the models AakaarIO
        # actually calls); a model already in the book is never overwritten.
        have = {(p, m) for p, m in s.exec(select(ModelPrice.provider, ModelPrice.model)).all()}
        for p in MODEL_PRICES:
            if (p["provider"], p["model"]) not in have:
                s.add(ModelPrice(**p))
        if not s.exec(select(FxRate).limit(1)).first():
            s.add(FxRate(**FX))
        if not s.exec(select(CreditPolicy).limit(1)).first():
            s.add(CreditPolicy(**POLICY))
        s.commit()


def migrate(bind) -> None:
    from sqlmodel import SQLModel

    from . import models  # noqa: F401 — registers the ACE tables

    # Only ACE's own tables: the rest of the schema belongs to app/cai.py.
    SQLModel.metadata.create_all(bind, tables=[t for name, t in SQLModel.metadata.tables.items() if name.startswith("ace_")])
    added = migrate_ledger(bind)
    if added:
        log.info("ledger columns added: %s", ", ".join(added))
    added = migrate_invocations(bind)
    if added:
        log.info("invocation columns added: %s", ", ".join(added))
    install_ledger_guard(bind)
    seed(bind)
