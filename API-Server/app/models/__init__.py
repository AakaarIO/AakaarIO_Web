from fastapi import Depends
from sqlmodel import Session, select, create_engine
from uuid import UUID

from app.core.config import DATABASE_URI

from .user import User

from typing import Annotated, Literal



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


def register_user(user: User, session: SessionDep) -> tuple[Literal[200, 500], str]:
    try:
        session.add(user)
        session.commit()
        session.refresh(user)
        return 200, "Successfully Registered"

    except Exception as E:
        session.rollback()
        return 500, str(E)
