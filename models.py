from pydantic import BaseModel

class RefinedPrompt(BaseModel):
    ui_component_name: str
    technical_instructions: str
    suggested_layout: str 