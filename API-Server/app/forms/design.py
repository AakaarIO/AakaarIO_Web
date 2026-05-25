from pydantic import BaseModel
from typing import Optional, Any

# Existing model 
class DesignGenRequest(BaseModel):
    prompt: str
    context: Optional[Any] = None

# NEW — for the Frontend UI Generator
class UIGenRequest(BaseModel):
    description: str  # "a login form with email and password"
    niche: str        # "SaaS Dashboard"