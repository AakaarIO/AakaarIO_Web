from typing import Annotated, Literal
from uuid import UUID

from fastapi import Depends
from sqlalchemy import event
from sqlmodel import Session, create_engine, select

from app.core.config import (
    DATABASE_URI, DB_MAX_OVERFLOW, DB_POOL_RECYCLE_SECONDS, DB_POOL_SIZE,
)

from .user import User


def _make_engine():
    if DATABASE_URI.startswith("sqlite"):
        # SQLite: allow the threadpool to share the file, and wait on the write
        # lock instead of failing instantly with "database is locked".
        eng = create_engine(
            DATABASE_URI,
            connect_args={"check_same_thread": False, "timeout": 30},
        )

        @event.listens_for(eng, "connect")
        def _sqlite_pragmas(dbapi_conn, _record):  # pragma: no cover - driver hook
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA journal_mode=WAL")
            cur.execute("PRAGMA foreign_keys=ON")
            cur.close()

        return eng

    # Postgres: bounded per-process pool, pre-ping to survive failovers, and a
    # max lifetime so connections rebalance across PgBouncer/replicas.
    return create_engine(
        DATABASE_URI,
        pool_size=DB_POOL_SIZE,
        max_overflow=DB_MAX_OVERFLOW,
        pool_pre_ping=True,
        pool_recycle=DB_POOL_RECYCLE_SECONDS,
        pool_use_lifo=False,  # FIFO: spread load instead of hammering one conn
    )


engine = _make_engine()


def get_session():
    with Session(engine) as session:
        yield session


SessionDep = Annotated[Session, Depends(get_session)]


def normalise_email(email: str) -> str:
    return (email or "").strip().lower()


def get_user(email: str, session: SessionDep) -> User | None:
    return session.get(User, normalise_email(email))


def get_user_by_id(uid: str, session: SessionDep) -> User | None:
    # User.uid is a UUID column. Binding a str raises
    # "'str' object has no attribute 'hex'" at parameter binding. Coerce, and
    # treat a malformed uid as "no such user" rather than an error.
    try:
        key = uid if isinstance(uid, UUID) else UUID(str(uid))
    except (ValueError, AttributeError, TypeError):
        return None
    return session.exec(select(User).where(User.uid == key)).first()


def register_user(user: User, session: SessionDep) -> tuple[Literal[200, 409, 500], str]:
    from sqlalchemy.exc import IntegrityError

    try:
        session.add(user)
        session.commit()
        session.refresh(user)
        return 200, "Successfully Registered"
    except IntegrityError:
        session.rollback()
        # Never echo the driver error: it leaks schema and confirms the email.
        return 409, "An account with that email already exists"
    except Exception:
        session.rollback()
        return 500, "Registration failed"
