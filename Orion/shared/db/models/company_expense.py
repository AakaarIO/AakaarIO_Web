"""Money the company spends, entered by Owners and Admins (Company page).

Plan and AI costs are added automatically when the page is built; these rows
are everything else (software, infrastructure, salaries, ...).
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from sqlalchemy import Date, Index, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class CompanyExpense(WorkspaceEntity):
    __tablename__ = "company_expenses"
    __table_args__ = (Index("ix_company_expenses_month", "workspace_id", "spent_on"),)

    spent_on: Mapped[date] = mapped_column(Date, nullable=False)
    category: Mapped[str] = mapped_column(String(40), nullable=False)
    vendor: Mapped[str] = mapped_column(String(120), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, server_default="INR")
    note: Mapped[str | None] = mapped_column(Text, nullable=True)


__all__ = ["CompanyExpense"]
