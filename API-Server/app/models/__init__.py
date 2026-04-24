from fastapi import Depends
from sqlmodel import Session, select, create_engine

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
        statement = select(User).where(User.uid == uid)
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
