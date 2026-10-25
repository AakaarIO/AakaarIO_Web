# app/core/dblock.py
# A transaction-scoped lock for check-then-write sequences ("is there already a
# pending one? if not, create it") so concurrent requests — rapid clicks, two
# tabs, retries, several workers — can't both pass the check.
#
#   Postgres  pg_advisory_xact_lock(key)  — waits for the key, released at commit/rollback
#   SQLite    a no-op write takes the database write lock before anything is read
#             (one writer at a time; others wait up to the busy timeout)
#
# Call it as the first statement of the transaction, then read, decide and write.

from sqlalchemy import text
from sqlmodel import Session


def lock(s: Session, key: str, table: str) -> None:
    """Serialise this transaction against others using the same `key`.
    `table` is any existing table (SQLite takes its lock with a no-op write to it)."""
    if not table.replace("_", "").isalnum():
        raise ValueError("table must be a plain table name")
    if s.get_bind().dialect.name == "postgresql":
        s.execute(text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": key})
    else:
        s.execute(text(f"DELETE FROM {table} WHERE 0"))  # starts the write transaction
