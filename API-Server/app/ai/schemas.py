"""
AgentTaskMessage, BlueprintJSON, FeedbackPayload — shared contracts between all agents.
Every inter-agent message uses these schemas. Never pass raw dicts between agents.
"""
from __future__ import annotations

from pydantic import BaseModel, Field
from typing import Optional, Any, Literal
from enum import Enum
import uuid
from datetime import datetime


class AgentState(str, Enum):
    PENDING    = "PENDING"
    PROCESSING = "PROCESSING"
    SUBMITTED  = "SUBMITTED"
    REVIEWING  = "REVIEWING"
    APPROVED   = "APPROVED"
    FAILED     = "FAILED"
    ESCALATED  = "ESCALATED"   # 3rd consecutive failure → human review


class ModelTier(str, Enum):
    TIER1 = "tier1" # Fast/Cheap (Gemini Flash, Haiku)
    TIER2 = "tier2" # Balanced (Gemini Pro, Sonnet)
    TIER3 = "tier3" # High Quality (Gemini Ultra, Opus)


class LLMOptions(BaseModel):
    json_mode: bool = False
    use_cache: bool = True
    system_prompt: Optional[str] = None
    blueprint_context: Optional[dict[str, Any]] = None
    temperature: float = 0.7
    max_tokens: int = 8192


class FeedbackPayload(BaseModel):
    """Structured failure from a quality gate check, sent back to the failing agent."""
    check_name: str         # e.g. "QG5_SECURITY_BASELINE"
    severity: Literal["BLOCKING", "ADVISORY"]
    file: str               # file path where the issue was found
    line: Optional[int] = None
    fix_instruction: str    # exact fix instruction — the agent reads this verbatim


class AgentTaskMessage(BaseModel):
    """The envelope passed between Boss Agent and every sub-agent."""
    task_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    agent_id: int           # 0=Boss 1=Blueprint 2=Backend 3=Frontend 4=Deploy
    project_id: str
    user_id: str
    retry_count: int = 0    # incremented on each failure (max 3)
    state: AgentState = AgentState.PENDING
    payload_hash: str = ""  # SHA256 of input — used for Redis deduplication
    context: dict[str, Any] = Field(default_factory=dict)
    feedback: list[FeedbackPayload] = Field(default_factory=list)
    created_at: datetime = Field(default_factory=datetime.utcnow)


# ─────────────────────────────────────────────────────────────────
# Blueprint JSON — output of Blueprint Agent, input to Backend/Frontend agents
# ─────────────────────────────────────────────────────────────────

class DBField(BaseModel):
    name: str
    type: str                               # "String" | "Int" | "Boolean" | "DateTime" | "Float"
    nullable: bool = False
    fk_to: Optional[str] = None            # e.g. "User.id"
    unique: bool = False


class DBTable(BaseModel):
    name: str
    fields: list[DBField]
    indexes: list[str] = Field(default_factory=list)  # field names to index


class APIEndpoint(BaseModel):
    method: str                # GET | POST | PUT | DELETE | PATCH
    path: str                  # e.g. "/api/v1/orders/{id}"
    auth_required: bool = True
    request_schema: Optional[dict[str, Any]] = None
    response_schema: Optional[dict[str, Any]] = None
    description: str = ""


class PageDefinition(BaseModel):
    name: str
    route: str                 # e.g. "/dashboard"
    components: list[str]      # component names rendered on this page
    auth_required: bool = True


class BlueprintJSON(BaseModel):
    """
    Output schema of Blueprint Agent.
    Boss Agent validates this with Pydantic before dispatching Backend/Frontend agents.
    """
    project_name: str
    system_type: Literal["CRM", "ecommerce", "booking", "dashboard", "CRUD", "marketplace", "SaaS"]
    pages: list[PageDefinition]
    api_endpoints: list[APIEndpoint]
    database_tables: list[DBTable]
    auth_model: dict[str, Any]      # {type: "jwt", roles: [...], social_login: bool}
    integrations: list[str]         # ["razorpay", "whatsapp", "gst"]
    description: str = ""           # original user description


class GenerationResult(BaseModel):
    """Returned by Blueprint Agent to Boss Agent."""
    task_id: str
    project_id: str
    state: AgentState
    blueprint: Optional[BlueprintJSON] = None
    error: Optional[str] = None
    usage: dict[str, int] = Field(default_factory=dict)   # token usage stats
    retry_count: int = 0
