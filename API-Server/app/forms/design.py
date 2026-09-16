from pydantic import BaseModel
from typing import Optional, Any

# Unified generator — frontend UI + backend code together
class FullGenRequest(BaseModel):
    description: str
    niche: Optional[str] = None
    backend_niche: Optional[str] = None

# Existing model — AI Canvas chat feature
class DesignGenRequest(BaseModel):
    prompt: str
    context: Optional[Any] = None

# JSX Generator 
class UIGenRequest(BaseModel):
    description: str
    niche: str

# Canvas Generator — matches what PromptEntry.jsx and Editor.jsx send
class CanvasGenRequest(BaseModel):
    prompt: str                    # what the user typed
    template: Optional[str] = None # template id e.g. "saas", "ecommerce"
    context: Optional[Any] = None  # current canvas elements (from Editor chat)

    