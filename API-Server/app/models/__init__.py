from fastapi import Depends
from sqlmodel import Session, select, create_engine

from app.core.config import DATABASE_URI

from .user import User, Token, Prompts
from .project import Project, GenerationJob, PromptRegistry

from typing import Annotated, Literal
import json


engine = create_engine(DATABASE_URI)

def get_session():
    with Session(engine) as session:
        yield session


SessionDep = Annotated[Session, Depends(get_session)]


# ── User helpers ──────────────────────────────────────────────────

def get_user(email: str, session: SessionDep) -> User | None:
    try:
        user = session.get(User, email)
        return user
    except Exception as E:
        print(f"Database error while fetching user {email}: {E}")
        raise


def get_user_by_id(uid: str, session: SessionDep) -> User | None:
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
        return 500, "Registration failed. Please try again."


# ── Project helpers ───────────────────────────────────────────────

def create_project(project: Project, session: Session) -> tuple[Literal[200, 500], str]:
    try:
        session.add(project)
        session.commit()
        session.refresh(project)
        return 200, project.id
    except Exception as E:
        session.rollback()
        return 500, str(E)


def get_project(project_id: str, session: Session) -> Project | None:
    return session.get(Project, project_id)


def create_generation_job(job: GenerationJob, session: Session) -> tuple[Literal[200, 500], str]:
    try:
        session.add(job)
        session.commit()
        session.refresh(job)
        return 200, job.task_id
    except Exception as E:
        session.rollback()
        return 500, str(E)


def update_job_state(
    task_id: str,
    state: str,
    session: Session,
    error: str | None = None,
    usage: dict | None = None,
) -> None:
    """Update GenerationJob state (and optional error/usage). Called after agent completes."""
    from datetime import datetime
    job = session.get(GenerationJob, task_id)
    if job:
        job.state = state
        job.updated_at = datetime.utcnow()
        if error is not None:
            job.error = error[:2048]
        if usage:
            job.input_tokens       = usage.get("input_tokens", 0)
            job.output_tokens      = usage.get("output_tokens", 0)
            job.cache_read_tokens  = usage.get("cache_read_tokens", 0)
            job.cache_write_tokens = usage.get("cache_write_tokens", 0)
        session.add(job)
        session.commit()

