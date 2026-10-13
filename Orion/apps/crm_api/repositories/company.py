"""Company repository. No business logic — see shared.db.repository."""

from __future__ import annotations

from apps.crm_api.models.company import Company
from shared.db.repository import WorkspaceScopedRepository


class CompanyRepository(WorkspaceScopedRepository[Company]):
    model = Company


__all__ = ["CompanyRepository"]
