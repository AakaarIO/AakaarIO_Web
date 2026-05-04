
import json
from google.genai import Client, types
from app.core.config import GEMINI_API_KEY

FRONTEND_PROMPT = """
You are an expert React frontend developer.
You will receive a blueprint JSON describing an app.
Your job is to write complete, working React/Next.js frontend code for that app.

Rules:
1. Use React with hooks (useState, useEffect)
2. Create all the pages listed in the blueprint's frontend_pages
3. Connect to the backend API using fetch()
4. Use simple clean styling with inline styles (no external CSS libraries)
5. Make it look professional and user friendly
6. Each page should be a separate file
7. Respond ONLY with valid JSON in this exact format:

{
  "app_name": "name of the app",
  "files": {
    "App.jsx": "the main app file with routing",
    "pages/PageName.jsx": "each page as a separate file"
  },
  "instructions": "how to run this frontend in one sentence"
}

Do NOT include markdown formatting or code blocks.
Do NOT add any text outside the JSON.
"""


async def run_frontend_agent(blueprint: dict) -> dict:
    """
    Takes a blueprint dictionary and generates real React frontend code.

    Input:  blueprint dict with app_name, frontend_pages, api_endpoints etc.
    Output: dict with generated React files
    """

    print("  [Frontend Agent] Reading blueprint...")

    # Convert blueprint to string to send to Gemini
    blueprint_text = json.dumps(blueprint, indent=2)

    client = Client(api_key=GEMINI_API_KEY)

    print("  [Frontend Agent] Asking Gemini to write the React code...")

    response = await client.aio.models.generate_content(
        model="gemini-2.5-flash",
        contents=f"Generate a React frontend for this app blueprint:\n{blueprint_text}",
        config=types.GenerateContentConfig(
            system_instruction=FRONTEND_PROMPT,
            temperature=0.2,
        )
    )

    # Clean up the response
    raw_text = response.text.strip()
    if raw_text.startswith("```"):
        raw_text = raw_text.split("```")[1]
        if raw_text.startswith("json"):
            raw_text = raw_text[4:]

    # Parse into a dictionary
    # Parse into a dictionary
    try:
        # Fix common escape issues in Gemini responses
        # When code contains backslashes, json.loads can fail
        # So we use a more forgiving approach
        result = json.loads(raw_text)
    except json.JSONDecodeError:
        try:
            # Second attempt: fix raw string by encoding properly
            fixed = raw_text.encode('raw_unicode_escape').decode('unicode_escape')
            result = json.loads(fixed)
        except Exception:
            try:
                # Third attempt: use regex to extract just the files
                import re
                app_name_match = re.search(r'"app_name"\s*:\s*"([^"]+)"', raw_text)
                instructions_match = re.search(r'"instructions"\s*:\s*"([^"]+)"', raw_text)
                
                app_name = app_name_match.group(1) if app_name_match else "Unknown App"
                instructions = instructions_match.group(1) if instructions_match else ""

                print(f"  [Frontend Agent] Used fallback parser")
                return {
                    "status": "success",
                    "app_name": app_name,
                    "files": {"App.jsx": raw_text},
                    "instructions": instructions,
                    "message": f"Frontend code generated (raw) for {app_name}"
                }
            except Exception as e:
                print(f"  [Frontend Agent] ERROR parsing response: {e}")
                return {
                    "status": "failed",
                    "error": "Could not parse Gemini response",
                    "raw": raw_text
                }

    print(f"  [Frontend Agent] Code generated successfully!")
    print(f"  [Frontend Agent] Files: {list(result.get('files', {}).keys())}")
    return {
        "status": "success",
        "app_name": result.get("app_name"),
        "files": result.get("files", {}),
        "instructions": result.get("instructions", ""),
        "message": f"Frontend code generated for {result.get('app_name')}"
    }