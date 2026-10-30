"""Declarative base and the column mixins global_rule 2 requires.

Rule 2: every table carries `workspace_id`, `created_by`, `created_at`,
`updated_at`. Those columns live in mixins rather than being retyped per model
so a new entity cannot accidentally omit them.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, MetaData, func
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

# Explicit naming convention so Alembic autogenerate produces stable,
# human-readable constraint names instead of database-assigned ones.
NAMING_CONVENTION = {
    "ix": "ix_%(table_name)s_%(column_0_N_name)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


class UUIDPrimaryKeyMixin:
    """Server-generated UUID primary key.

    `gen_random_uuid()` is built into PostgreSQL 13+, so this needs no
    extension and keeps id generation authoritative in the database.
    """

    id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        primary_key=True,
        server_default=func.gen_random_uuid(),
    )


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class AuthorshipMixin:
    """`created_by` — nullable because system-originated rows have no actor.

    Seeded rows and platform-triggered runs are not attributable to a user;
    forcing a sentinel user row to satisfy the FK would be worse than allowing
    NULL and reading it as "the platform did this".
    """

    created_by: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )


class WorkspaceScopedMixin:
    """Tenant discriminator enforced by `WorkspaceScopedRepository`.

    Indexed on every table because *every* scoped query filters on it.
    """

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )


class WorkspaceEntity(
    UUIDPrimaryKeyMixin,
    WorkspaceScopedMixin,
    AuthorshipMixin,
    TimestampMixin,
    Base,
):
    """Base for every tenant-owned table: id + workspace_id + authorship + timestamps."""

    __abstract__ = True


__all__ = [
    "NAMING_CONVENTION",
    "AuthorshipMixin",
    "Base",
    "TimestampMixin",
    "UUIDPrimaryKeyMixin",
    "WorkspaceEntity",
    "WorkspaceScopedMixin",
]
