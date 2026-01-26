import os
import json
import re
import logging
from dotenv import load_dotenv

# --- SETUP ---
load_dotenv()
logging.basicConfig(level=logging.ERROR)

# --- IMPORTS (Safe) ---
try:
    from google import genai
    from google.genai import types
except ImportError:
    pass 

try:
    from anthropic import AsyncAnthropic
except ImportError:
    pass 

# --- CONFIGURATION ---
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

# --- SHARED HELPER ---
def _clean_json(text: str) -> dict:
    try:
        match = re.search(r"\{.*\}", text, re.DOTALL)
        if match:
            return json.loads(match.group(0))
    except Exception:
        pass
    return {"code": text, "prompt": "Error parsing JSON"}

# --- FUNCTION 1: GEMINI ---
async def gemini_generate(prompt: str) -> dict:
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key: return {"code": "Error: Missing GEMINI_API_KEY", "prompt": prompt}
    
    client = genai.Client(api_key=api_key)
    
    try:
        response = await client.aio.models.generate_content(
            model="gemini-2.5-flash",
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=CODE_GEN_PROMPT,
                temperature=0.3, 
            )
        )
        return _clean_json(response.text)
    except Exception as e:
        return {"code": f"Error: {str(e)}", "prompt": prompt}

# --- FUNCTION 2: CLAUDE ---
async def claude_generate(prompt: str) -> dict:
    api_key = os.getenv("ANTHROPIC_API_KEY")
    if not api_key: return {"code": "Error: Missing ANTHROPIC_API_KEY", "prompt": prompt}

    client = AsyncAnthropic(api_key=api_key)
    
    try:
        response = await client.messages.create(
            model="claude-3-5-sonnet-20241022",
            max_tokens=2048,
            system=CODE_GEN_PROMPT,
            messages=[{"role": "user", "content": prompt}]
        )
        return _clean_json(response.content[0].text)
    except Exception as e:
        return {"code": f"Error: {str(e)}", "prompt": prompt}