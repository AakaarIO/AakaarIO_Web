"""The permission catalog.

Permissions are facts about the software, so they live in code and are synced
into the database rather than being authored per tenant (see the note in
`shared/db/models/rbac.py`).

Later phases extend `CATALOG` as they add resources; `sync_catalog` is
idempotent, so it can run on every deploy.
"""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac.repository import PermissionRepository


@dataclass(frozen=True, slots=True)
class PermissionSpec:
    resource: str
    action: str
    description: str

    @property
    def code(self) -> str:
        return f"{self.resource}:{self.action}"


#: Each phase adds its own resources here alongside the routers that enforce
#: them.
CATALOG: tuple[PermissionSpec, ...] = (
    # Phase 1
    PermissionSpec("runs", "read", "View runs and their progress"),
    PermissionSpec("audit", "read", "View the workspace audit trail"),
    # Phase 2 — CRM core domain
    PermissionSpec("leads", "read", "View leads"),
    PermissionSpec("leads", "write", "Create, update, delete and convert leads"),
    PermissionSpec("contacts", "read", "View contacts"),
    PermissionSpec("contacts", "write", "Create, update and delete contacts"),
    PermissionSpec("companies", "read", "View companies"),
    PermissionSpec("companies", "write", "Create, update and delete companies"),
    PermissionSpec("deals", "read", "View deals"),
    PermissionSpec("deals", "write", "Create, update, delete and transition deals"),
    PermissionSpec("tasks", "read", "View tasks"),
    PermissionSpec("tasks", "write", "Create, update, delete and complete tasks"),
    PermissionSpec("pipeline_stages", "read", "View pipeline stages"),
    PermissionSpec("pipeline_stages", "write", "Create, update and delete pipeline stages"),
    # Phase 4 — Data Belt foundations
    PermissionSpec("sources", "read", "View data sources and discover their schema"),
    PermissionSpec("sources", "write", "Configure, update, delete and test-connect data sources"),
    PermissionSpec("ingestion", "write", "Trigger an ingestion run"),
    # Phase 5 — pipelines, quality, schema registry
    PermissionSpec("pipelines", "read", "View pipelines and their DAG"),
    PermissionSpec("pipelines", "write", "Create, update, delete and trigger pipelines"),
    # Phase 6 — lakehouse, warehouse, storage & optimize
    PermissionSpec("warehouse", "read", "Run ad-hoc queries against the Warehouse"),
    # Phase 7 — semantic layer & embeddings
    PermissionSpec("semantic", "read", "Query named metrics through the semantic layer"),
    PermissionSpec("analytics", "read", "Query CRM Analytics metrics (same semantic layer)"),
    PermissionSpec("embeddings", "write", "Embed and store document chunks"),
    PermissionSpec("embeddings", "read", "Run semantic-search queries"),
    # Phase 8 — CDC & streaming
    PermissionSpec("streaming", "write", "Trigger CDC polls, consumers, and DLQ replay"),
    # Phase 9 — APIs & integrations, monitoring, logs
    PermissionSpec("api_keys", "read", "View API keys"),
    PermissionSpec("api_keys", "write", "Create and revoke API keys"),
    PermissionSpec("webhooks", "read", "View webhook subscriptions"),
    PermissionSpec("webhooks", "write", "Create webhook subscriptions and trigger delivery"),
    PermissionSpec("logs", "read", "Query the structured log store"),
    PermissionSpec("integrations", "write", "Start and complete a third-party OAuth flow"),
    # AakaarIO integration
    PermissionSpec("automations", "read", "View automation workflows and their runs"),
    PermissionSpec("automations", "write", "Create, edit, run and delete automation workflows"),
    # Platform workspace (Storage, Semantic Layer, APIs & Integrations, Settings)
    PermissionSpec("semantic", "write", "Create, edit, publish and restore semantic metric definitions"),
    PermissionSpec("integrations", "read", "View integration connections and their verified status"),
    PermissionSpec("workspace", "read", "View workspace settings, plan and members"),
    PermissionSpec("workspace", "admin", "Rename the workspace and change members' roles"),
    PermissionSpec("ingest", "write", "Push integration events to the ingest edge"),
    PermissionSpec("integrations.aakaario", "read", "View the AakaarIO customer lifecycle"),
    # Team & Sync-up
    PermissionSpec("teams", "read", "View the workspace's teams and their members"),
    PermissionSpec("teams", "write", "Create, rename and delete teams; change members and leads"),
    PermissionSpec("syncup", "read", "Open the Sync-up rooms you can access and their meetings"),
    PermissionSpec("syncup", "write", "Create Sync-up rooms and schedule meetings in them"),
    # ORION AEGIS — organisation structure, access policies, agent identities
    PermissionSpec("aegis", "read", "View departments, the permission matrix, policies and agents"),
    PermissionSpec("aegis", "write", "Manage departments, access policies and agent identities"),
    # Team access (shared/aegis/team_access.py): what an Admin can hand a team
    PermissionSpec("databelt", "read", "Open the Data Belt to look, without changing anything"),
    PermissionSpec("github", "read", "See the GitHub page: activity, commits, branches, pull requests, issues"),
    PermissionSpec("github", "report", "Report issues into the repositories an Admin opened for it"),
    PermissionSpec("automations", "own", "Build, test, schedule and run their own automations"),
    PermissionSpec("automations", "act", "Use steps that change things in their own automations"),
)


async def sync_catalog(session: AsyncSession) -> list[str]:
    """Insert any missing catalog entries. Returns every known permission code.

    Deliberately never deletes: a permission that disappears from the code
    would otherwise silently revoke access mid-deploy. Removal is an explicit
    migration.
    """
    repo = PermissionRepository(session)
    for spec in CATALOG:
        await repo.ensure(
            resource=spec.resource,
            action=spec.action,
            description=spec.description,
        )
    return [spec.code for spec in CATALOG]


__all__ = ["CATALOG", "PermissionSpec", "sync_catalog"]
