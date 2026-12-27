"""Notifications about automations: a category of their own.

When an automation fails, switches itself off, recovers or (if asked) finishes,
whoever saved it and the Admins and Owners are told. "automation" joins the
notification categories, so each person can switch those emails off by itself.

Revision ID: 0048_automation_notices
Revises: 0047_company_inbox
Create Date: 2026-12-31
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0048_automation_notices"
down_revision: str | None = "0047_company_inbox"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD = "category IN ('task', 'leave', 'meeting', 'attendance', 'team')"
NEW = "category IN ('task', 'leave', 'meeting', 'attendance', 'team', 'automation')"
TABLES = ("notifications", "notification_preferences")


def _swap(rule: str) -> None:
    for table in TABLES:
        name = op.f(f"ck_{table}_category")  # the full name: the naming rule must not prefix it again
        op.drop_constraint(name, table, type_="check")
        op.create_check_constraint(name, table, rule)


def upgrade() -> None:
    _swap(NEW)


def downgrade() -> None:
    for table in TABLES:
        op.execute(f"DELETE FROM {table} WHERE category = 'automation'")  # noqa: S608 - fixed names
    _swap(OLD)
