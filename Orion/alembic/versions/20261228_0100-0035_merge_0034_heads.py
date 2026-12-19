"""Join the two 0034 updates (GitHub tracking and time zones) into one chain.

Both were written on top of 0033_habits in parallel PRs, which left the
history with two heads, and `alembic upgrade head` refuses to run then.
This update changes no tables; it only makes 0035 the single head again.
It works whether a database already has one, both or neither of the 0034s.

Revision ID: 0035_merge_0034_heads
Revises: 0034_github_tracking, 0034_timezones
Create Date: 2026-12-28
"""

from __future__ import annotations

from collections.abc import Sequence

revision: str = "0035_merge_0034_heads"
down_revision: str | Sequence[str] | None = ("0034_github_tracking", "0034_timezones")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
