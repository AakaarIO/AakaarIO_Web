from fastapi import Depends
from sqlmodel import Session, select, create_engine
from uuid import UUID

from app.core.config import DATABASE_URI

from .user import User

from typing import Annotated, Literal

import logging
from sqlalchemy.exc import IntegrityError

engine = create_engine(DATABASE_URI)

def get_session():
    with Session(engine) as session:
        yield session


SessionDep = Annotated[Session, Depends(get_session)]


def get_user(email: str, session: SessionDep) -> User|None:
    try:
        user = session.get(User, {"email": email})
        return user

    except Exception as E:
        print(f"Database error while fetching user {email}: {E}")
        raise


def get_user_by_id(uid: str, session: SessionDep) -> User|None:
    try:
        # User.uid is a UUID column. Binding a str raises
        # "'str' object has no attribute 'hex'" at parameter binding, which
        # made every /auth/2fa/{uid} request 500. Coerce, and treat a
        # malformed uid as "no such user" rather than an error.
        try:
            key = uid if isinstance(uid, UUID) else UUID(str(uid))
        except (ValueError, AttributeError, TypeError):
            return None

        statement = select(User).where(User.uid == key)
        user = session.exec(statement).first()
        return user

    except Exception as E:
        print(f"Database error while fetching user by ID {uid}: {E}")
        raise


def migrate_user_columns(bind) -> list[str]:
    """Add columns newer versions of the user table have (create_all never
    alters an existing table). Additive only; SQLite and Postgres."""
    from sqlalchemy import inspect, text

    insp = inspect(bind)
    if not insp.has_table("user"):
        return []
    have = {c["name"] for c in insp.get_columns("user")}
    added = []
    for name, ddl in {"email_verified": "BOOLEAN NOT NULL DEFAULT FALSE", "otp_attempts": "INTEGER NOT NULL DEFAULT 0",
                      "token_version": "INTEGER NOT NULL DEFAULT 0", "twofa_confirmed": "BOOLEAN NOT NULL DEFAULT FALSE"}.items():
        if name not in have:
            with bind.begin() as conn:
                conn.execute(text(f'ALTER TABLE "user" ADD COLUMN {name} {ddl}'))
            added.append(name)
    return added


def mark_email_verified(session: Session, user: User) -> None:
    if not user.email_verified:
        user.email_verified = True
        session.add(user)


def register_user(user: User, session: SessionDep) -> tuple[Literal[200, 409, 500], str]:
    try:
        session.add(user)
        session.commit()
        session.refresh(user)
        return 200, "Successfully Registered"

    except IntegrityError:
        # The email is already taken (it is the table's primary key).
        session.rollback()
        return 409, "An account with this email already exists. Try signing in."

    except Exception:
        session.rollback()
        logging.getLogger("aakaario.auth").exception("register_user failed")
        return 500, "We couldn't create your account right now. Please try again."
