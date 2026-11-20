"""CRM domain models, imported here so Alembic autogenerate and the app both
see a fully populated metadata from a single import."""

from apps.crm_api.models.automation import AutomationStore
from apps.crm_api.models.calendar_event import CalendarEvent
from apps.crm_api.models.company import Company
from apps.crm_api.models.contact import Contact
from apps.crm_api.models.deal import Deal, DealStatus
from apps.crm_api.models.lead import Lead, LeadStatus
from apps.crm_api.models.pipeline_stage import PipelineStage
from apps.crm_api.models.task import Task, TaskStatus
from apps.crm_api.models.team import SyncRoom, SyncRoomMember, Team, TeamMember

__all__ = [
    "AutomationStore",
    "CalendarEvent",
    "Company",
    "Contact",
    "Deal",
    "DealStatus",
    "Lead",
    "LeadStatus",
    "PipelineStage",
    "SyncRoom",
    "SyncRoomMember",
    "Task",
    "TaskStatus",
    "Team",
    "TeamMember",
]
