import json
from google.genai import Client, types
from app.core.config import GEMINI_API_KEY

BACKEND_PROMPT = """
You are an expert Python backend developer.
You will receive a blueprint JSON describing an app.
Your job is to write a complete, working FastAPI backend for that app.

Rules:
1. Use FastAPI and Python 3.12
2. Include all the API endpoints listed in the blueprint
3. Use simple in-memory lists for data storage (no database needed)
4. Include proper request/response models using Pydantic
5. Add a health check endpoint GET /health
6. Write clean, well-commented code
7. Respond ONLY with valid JSON in this exact format:

{
  "app_name": "name of the app",
  "files": {
    "main.py": "the complete python code here",
    "models.py": "the pydantic models here"
  },
  "instructions": "how to run this app in one sentence"
}

Do NOT include markdown formatting or code blocks.
Do NOT add any text outside the JSON.
"""


async def run_backend_agent(blueprint: dict) -> dict:
    """
    Takes a blueprint dictionary and generates real FastAPI backend code.
    
    Input:  blueprint dict with app_name, api_endpoints, database_tables etc.
    Output: dict with generated Python files
    """

    print("  [Backend Agent] Reading blueprint...")

    # Convert blueprint to a string so we can send it to Gemini
    blueprint_text = json.dumps(blueprint, indent=2)

    client = Client(api_key=GEMINI_API_KEY)

    print("  [Backend Agent] Asking Gemini to write the code...")

    response = await client.aio.models.generate_content(
        model="gemini-2.5-flash",
        contents=f"Generate a FastAPI backend for this app blueprint:\n{blueprint_text}",
        config=types.GenerateContentConfig(
            system_instruction=BACKEND_PROMPT,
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
    try:
        result = json.loads(raw_text)
        print(f"  [Backend Agent] Code generated successfully!")
        print(f"  [Backend Agent] Files: {list(result.get('files', {}).keys())}")
        return {
            "status": "success",
            "app_name": result.get("app_name"),
            "files": result.get("files", {}),
            "instructions": result.get("instructions", ""),
            "message": f"Backend code generated for {result.get('app_name')}"
        }
    except json.JSONDecodeError as e:
        print(f"  [Backend Agent] ERROR parsing response: {e}")
        return {
            "status": "failed",
            "error": "Could not parse Gemini response",
            "raw": raw_text
        }