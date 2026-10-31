# app/core/frontend_gen/canvas_prompt_builder.py
# Purpose: Build a prompt that asks Gemini to generate
#          canvas elements (not JSX) for the canvas editor.

from app.utils.prompt_safety import BOUNDARY_INSTRUCTION, safe_user_block


def build_canvas_prompt(prompt: str, template: str = None) -> str:
    """
    Asks Gemini to return a JSON array of canvas elements
    that the Excalidraw-style editor can render directly.
    """

    template_hint = f"Style: {template} design aesthetic." if template else ""

    return f"""You are a UI canvas layout generator.
{BOUNDARY_INSTRUCTION}

Generate a JSON array of canvas elements for this request:
{safe_user_block(prompt)}
{template_hint}

ELEMENT SCHEMA — each element must have ALL these fields:
{{
  "id": "unique-string",
  "type": "container" | "text" | "button" | "input" | "logo",
  "x": number,
  "y": number,
  "width": number,
  "height": number,
  "content": "text content (empty string for container)",
  "style": "tailwind css classes as one string",
  "locked": false,
  "parentId": "container-1 (for all child elements)"
}}

STRICT RULES:
Rule 1: Return ONLY a valid JSON array. No markdown. No explanation. No backticks.
Rule 2: First element MUST be the container: id="container-1", type="container", x=0, y=0, width=900, height=600
Rule 3: ALL other elements must have parentId="container-1"
Rule 4: Use dark theme: bg-slate-900 or bg-gray-900 for container style
Rule 5: Use white/light colors for text: text-white, text-gray-200
Rule 6: Maximum 10 elements total including the container
Rule 7: Position elements logically — navbar at top, content in middle, footer at bottom
Rule 8: Use realistic Tailwind classes for styling

EXAMPLE OUTPUT FORMAT:
[
  {{"id":"container-1","type":"container","x":0,"y":0,"width":900,"height":600,"content":"","style":"bg-slate-900 overflow-hidden","locked":false}},
  {{"id":"text-1","type":"text","x":50,"y":80,"width":400,"height":50,"content":"Welcome Back","style":"text-4xl font-bold text-white","locked":false,"parentId":"container-1"}},
  {{"id":"button-1","type":"button","x":350,"y":500,"width":200,"height":50,"content":"Get Started","style":"bg-blue-600 text-white rounded-xl font-bold","locked":false,"parentId":"container-1"}}
]

Generate the canvas elements now:"""