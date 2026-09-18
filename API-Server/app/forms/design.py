from pydantic import BaseModel
from typing import Optional, Any, Literal
from uuid import UUID

# Unified generator — frontend UI + backend code together
class FullGenRequest(BaseModel):
    description: str
    niche: Optional[str] = None
    backend_niche: Optional[str] = None
    theme: Optional[Literal["light", "dark"]] = "light"

# Existing model — AI Canvas chat feature
class DesignGenRequest(BaseModel):
    prompt: str
    context: Optional[Any] = None

# JSX Generator
class UIGenRequest(BaseModel):
    description: str
    niche: str
    # "light" -> Apple design system, "dark" -> xAI design system.
    theme: Optional[Literal["light", "dark"]] = "light"

# Canvas Generator — matches what PromptEntry.jsx and Editor.jsx send
class CanvasGenRequest(BaseModel):
    prompt: str                    # what the user typed
    template: Optional[str] = None # template id e.g. "saas", "ecommerce"
    context: Optional[Any] = None  # current canvas elements (from Editor chat)
    theme: Optional[Literal["light", "dark"]] = "light"


# Blueprint Agent (Agent 1)
class BlueprintRequest(BaseModel):
    requirement: str
    # UUID, not str: this value becomes a directory name when the blueprint
    # artifact is written, so a free-form string would allow path traversal.
    project_id: Optional[UUID] = None


# Boss Agent (Agent 0) — full orchestrated run
class PipelineRequest(BaseModel):
    requirement: str
    project_id: Optional[UUID] = None
    theme: Optional[Literal["light", "dark"]] = "light"

    