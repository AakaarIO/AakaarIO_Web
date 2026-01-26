from google.genai import Client, types
# from anthropic import AsyncAnthropic

from . import clean_json, CODE_GEN_PROMPT

import os



# --- FUNCTION 1: GEMINI ---
async def gemini_generate(prompt: str) -> dict[str, str]:
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key: 
        return {"code": "Error: Missing GEMINI_API_KEY", "prompt": prompt}
    
    client = Client(api_key=api_key)
    
    try:
        response = await client.aio.models.generate_content(
            model="gemini-3-pro",
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=CODE_GEN_PROMPT,
                temperature=0.3, 
            )
        )
        return clean_json(str(response.text))
    except Exception as e:
        return {"code": f"Error: {str(e)}", "prompt": prompt}

# --- FUNCTION 2: CLAUDE ---
# async def claude_generate(prompt: str) -> dict:
#     api_key = os.getenv("ANTHROPIC_API_KEY")
#     if not api_key:
#         return {"code": "Error: Missing ANTHROPIC_API_KEY", "prompt": prompt}

#     client = AsyncAnthropic(api_key=api_key)
    
#     try:
#         response = await client.messages.create(
#             model="claude-3-5-sonnet-20241022",
#             max_tokens=2048,
#             system=CODE_GEN_PROMPT,
#             messages=[{"role": "user", "content": prompt}]
#         )
#         return clean_json(response[0]["text"])
#     except Exception as E:
#         return {"code": f"Error: {str(E)}", "prompt": prompt}