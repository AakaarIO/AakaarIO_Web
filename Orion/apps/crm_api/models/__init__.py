"""CRM domain models, imported here so Alembic autogenerate and the app both
see a fully populated metadata from a single import."""

from apps.crm_api.models.automation import (
    AutomationCard,
    AutomationEvent,
    AutomationRun,
    AutomationStore,
)
from apps.crm_api.models.calendar_event import CalendarEvent
from apps.crm_api.models.company import Company
from apps.crm_api.models.contact import Contact
from apps.crm_api.models.deal import Deal, DealStatus
from apps.crm_api.models.github import (
    GithubBranch,
    GithubCommit,
    GithubConnection,
    GithubEvent,
    GithubIssueRow,
    GithubLink,
    GithubPull,
)
from apps.crm_api.models.habit import Habit, HabitCheck
from apps.crm_api.models.lead import Lead, LeadStatus
from apps.crm_api.models.agreement import Agreement, AgreementBlob, AgreementSigner  # noqa: F401
from apps.crm_api.models.mail import Mailbox, MailMessage, MailReply
from apps.crm_api.models.meeting_attendance import MeetingAttendance, MeetingAttendanceLog
from apps.crm_api.models.nova import NovaChat, NovaMessage, NovaModelUsage, NovaUsage
from apps.crm_api.models.people_ops import (
    AttendanceRecord,
    LeaveRequest,
    Notification,
    NotificationPreference,
)
from apps.crm_api.models.pipeline_stage import PipelineStage
from apps.crm_api.models.record_note import RecordNote
from apps.crm_api.models.session_resource import (
    SessionFile,
    SessionFileBlob,
    SessionQuery,
    SessionQueryReply,
)
from apps.crm_api.models.task import Task, TaskEvent, TaskStatus
from apps.crm_api.models.team import SyncRoom, SyncRoomMember, Team, TeamMember
from apps.crm_api.models.vault import VaultBlob, VaultFile, VaultFolder, VaultGrant
from apps.crm_api.models.work_session import SessionReport, WorkSession

__all__ = [
    "AttendanceRecord",
    "AutomationCard",
    "AutomationEvent",
    "AutomationRun",
    "AutomationStore",
    "CalendarEvent",
    "Company",
    "Contact",
    "Deal",
    "DealStatus",
    "GithubBranch",
    "GithubCommit",
    "GithubConnection",
    "GithubEvent",
    "GithubIssueRow",
    "GithubLink",
    "GithubPull",
    "Habit",
    "HabitCheck",
    "Lead",
    "MailMessage",
    "MailReply",
    "Mailbox",
    "LeadStatus",
    "LeaveRequest",
    "MeetingAttendance",
    "MeetingAttendanceLog",
    "Notification",
    "NotificationPreference",
    "NovaChat",
    "NovaMessage",
    "NovaModelUsage",
    "NovaUsage",
    "PipelineStage",
    "RecordNote",
    "SessionFile",
    "SessionFileBlob",
    "SessionQuery",
    "SessionQueryReply",
    "SessionReport",
    "SyncRoom",
    "SyncRoomMember",
    "Task",
    "TaskEvent",
    "TaskStatus",
    "Team",
    "TeamMember",
    "VaultBlob",
    "VaultFile",
    "VaultFolder",
    "VaultGrant",
    "WorkSession",
]
