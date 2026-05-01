from pydantic import BaseModel
from typing import Optional, Any


class DesignGenRequest(BaseModel):
    prompt: str
    context: Optional[Any] = None