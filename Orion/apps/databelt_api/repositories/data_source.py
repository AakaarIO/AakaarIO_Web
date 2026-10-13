"""DataSource repository. No business logic — see shared.db.repository."""

from __future__ import annotations

from apps.databelt_api.models.data_source import DataSource
from shared.db.repository import WorkspaceScopedRepository


class DataSourceRepository(WorkspaceScopedRepository[DataSource]):
    model = DataSource


__all__ = ["DataSourceRepository"]
