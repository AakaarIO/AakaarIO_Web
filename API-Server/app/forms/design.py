from pydantic import BaseModel, Field
from typing import Optional, Any, Literal
from uuid import UUID

# Unified generator — frontend UI + backend code together
class FullGenRequest(BaseModel):
    description: str = Field(max_length=8000)
    niche: Optional[str] = Field(default=None, max_length=60)
    backend_niche: Optional[str] = Field(default=None, max_length=60)
    theme: Optional[Literal["light", "dark"]] = "light"

# Existing model — AI Canvas chat feature
class DesignGenRequest(BaseModel):
    prompt: str = Field(max_length=8000)
    context: Optional[Any] = None

# Arix (the canvas's frontend agent): the request, the page's elements, and
# the recent chat turns so follow-ups ("make it bigger") have context.
class ArixRequest(BaseModel):
    prompt: str = Field(max_length=8000)
    context: Optional[Any] = None
    history: Optional[list[dict]] = Field(default=None, max_length=40)
    # The editor's section-template library ({key, category, name, slots}),
    # used when the request is "build me a page".
    catalog: Optional[list[dict]] = Field(default=None, max_length=300)
    # Editor state (selection ids, pages, mode, theme) so "this"/"these" work,
    # and the element kit ({key, name}) Arix can insert from.
    state: Optional[dict] = None
    kit: Optional[list[dict]] = Field(default=None, max_length=300)
    # Project context for page builds: a compact Blueprint plan summary and
    # the project's brand (only when the user has customised it).
    project: Optional[dict] = None

# JSX Generator
class UIGenRequest(BaseModel):
    description: str = Field(max_length=8000)
    niche: str = Field(max_length=60)
    # "light" -> Apple design system, "dark" -> xAI design system.
    theme: Optional[Literal["light", "dark"]] = "light"

# Canvas Generator — matches what PromptEntry.jsx and Editor.jsx send
class CanvasGenRequest(BaseModel):
    prompt: str = Field(max_length=8000)  # what the user typed
    template: Optional[str] = Field(default=None, max_length=60)  # template id e.g. "saas", "ecommerce"
    context: Optional[Any] = None  # current canvas elements (from Editor chat)
    theme: Optional[Literal["light", "dark"]] = "light"


# Blueprint Agent (Agent 1)
class BlueprintRequest(BaseModel):
    requirement: str = Field(max_length=20000)
    # UUID, not str: this value becomes a directory name when the blueprint
    # artifact is written, so a free-form string would allow path traversal.
    project_id: Optional[UUID] = None


# Boss Agent (Agent 0) — full orchestrated run
class PipelineRequest(BaseModel):
    requirement: str = Field(max_length=20000)
    project_id: Optional[UUID] = None
    theme: Optional[Literal["light", "dark"]] = "light"

    