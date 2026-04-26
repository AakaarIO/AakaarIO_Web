"""
New SQLModel tables for the generation pipeline.
Project, GenerationJob, PromptRegistry.
"""
from __future__ import annotations

from datetime import datetime
from typing import Optional
from uuid import UUID, uuid4

from sqlmodel import Field, SQLModel


class Project(SQLModel, table=True):
    """One record per user-initiated project."""
    __tablename__ = "project"

    id: str = Field(default_factory=lambda: str(uuid4()), primary_key=True)
    owner_uid: str = Field(foreign_key="user.uid")
    name: str = Field(max_length=256)
    description: str = Field(max_length=2048)

    # State machine
    state: str = Field(default="PENDING", max_length=32)
    # PENDING → PROCESSING → APPROVED → DEPLOYED | FAILED | ESCALATED

    # Generated output
    blueprint_json: Optional[str] = Field(default=None)       # serialised BlueprintJSON
    live_url: Optional[str]       = Field(default=None, max_length=512)

    created_at: datetime = Field(default_factory=datetime.utcnow)
    updated_at: datetime = Field(default_factory=datetime.utcnow)


class GenerationJob(SQLModel, table=True):
    """Tracks each Blueprint Agent task_id and its lifecycle."""
    __tablename__ = "generationjob"

    task_id: str    = Field(primary_key=True, max_length=64)
    project_id: str = Field(foreign_key="project.id")
    agent_id: int   = Field(default=1)    # 1=Blueprint 2=Backend 3=Frontend 4=Deploy

    state: str       = Field(default="PENDING", max_length=32)
    retry_count: int = Field(default=0)

    # JSON-serialised list of FeedbackPayload dicts
    feedback_json: Optional[str] = Field(default=None)

    # LLM usage tracking
    input_tokens:       int = Field(default=0)
    output_tokens:      int = Field(default=0)
    cache_read_tokens:  int = Field(default=0)
    cache_write_tokens: int = Field(default=0)

    error: Optional[str] = Field(default=None, max_length=2048)

    created_at: datetime = Field(default_factory=datetime.utcnow)
    updated_at: datetime = Field(default_factory=datetime.utcnow)


class PromptRegistry(SQLModel, table=True):
    """Versioned prompt storage. Blueprint Agent loads system prompt from here."""
    __tablename__ = "promptregistry"

    id: Optional[int] = Field(default=None, primary_key=True)
    agent_id: int      = Field(index=True)    # 1=Blueprint 2=Backend 3=Frontend 4=Deploy
    prompt_type: str   = Field(max_length=32)  # "system" | "generation" | "feedback_injection"
    version: str       = Field(default="v1", max_length=16)
    content: str       = Field()               # the actual prompt text

    is_active: bool    = Field(default=True)   # only one active version per agent+type
    first_pass_rate: float = Field(default=0.0)  # % of runs passing QG on first attempt
    ab_test_pct: float = Field(default=0.0)    # % of traffic for A/B testing

    created_at: datetime = Field(default_factory=datetime.utcnow)
