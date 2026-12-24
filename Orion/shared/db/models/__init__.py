"""All ORM models, imported here so Alembic autogenerate sees a populated
`Base.metadata` from a single import.
"""

from shared.db.base import Base
from shared.db.models.aegis import (
    AccessPolicy,
    AgentIdentity,
    Department,
    DepartmentManager,
    TeamAccess,
)
from shared.db.models.api_key import ApiKey, ApiKeyScope
from shared.db.models.audit import AuditLog
from shared.db.models.company_document import CompanyDocument, CompanyDocumentBlob
from shared.db.models.company_expense import CompanyExpense
from shared.db.models.ingested_event import IngestedEvent
from shared.db.models.invite import WorkspaceInvite
from shared.db.models.log_entry import LogEntry, LogLevel
from shared.db.models.login_code import LoginCode
from shared.db.models.rbac import Permission, Role, RolePermission, UserRole
from shared.db.models.run import Run
from shared.db.models.user import User
from shared.db.models.webhook import WebhookSubscription
from shared.db.models.workspace import Workspace
from shared.db.models.workspace_setting import WorkspaceSetting

__all__ = [
    "AccessPolicy",
    "AgentIdentity",
    "Department",
    "DepartmentManager",
    "TeamAccess",
    "ApiKey",
    "ApiKeyScope",
    "AuditLog",
    "Base",
    "CompanyDocument",
    "CompanyDocumentBlob",
    "CompanyExpense",
    "IngestedEvent",
    "LogEntry",
    "LogLevel",
    "LoginCode",
    "Permission",
    "Role",
    "RolePermission",
    "Run",
    "User",
    "UserRole",
    "WebhookSubscription",
    "Workspace",
    "WorkspaceInvite",
    "WorkspaceSetting",
]
