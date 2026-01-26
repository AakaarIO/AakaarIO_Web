import json
from re import search, DOTALL


CODE_GEN_PROMPT = """
You are a Raw Code Generator.
1. You must output ONLY valid JSON.
2. The JSON key "code" must contain the solution code.
3. The JSON key "prompt" must contain the user's original request.
4. Do NOT include markdown formatting (```) inside the JSON value string.
5. Do NOT add any conversational text.

TARGET JSON FORMAT:
{
  "code": "print('Hello World')",
  "prompt": "Write a python hello world script"
}
"""

def clean_json(text: str) -> dict[str, str]:
    try:
        match = search(r"\{.*\}", text, DOTALL)
        if match:
            return json.loads(match.group(0))
    except Exception:
        pass
    return {"code": text, "prompt": "Error parsing JSON"}