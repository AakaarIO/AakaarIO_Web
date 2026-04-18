import json
from google.genai import Client, types
from app.core.config import GEMINI_API_KEY

# This is the instruction we give Gemini
BLUEPRINT_PROMPT = """
You are an expert software architect.
The user will describe an app they want to build.
Your job is to create a detailed blueprint plan for that app.

You must respond ONLY with valid JSON in this exact format:
{
  "app_name": "Name of the app",
  "description": "What the app does in one sentence",
  "database_tables": ["table1", "table2"],
  "api_endpoints": ["/endpoint1", "/endpoint2"],
  "frontend_pages": ["Page1", "Page2"],
  "features": ["feature1", "feature2"]
}

Do NOT include any text outside the JSON.
Do NOT use markdown or code blocks.
"""

async def create_blueprint(user_prompt: str) -> dict:
    """
    Takes a user's app idea and returns a structured blueprint.
    Example input: "Build me a CRM app"
    Example output: { "app_name": "CRM App", "database_tables": [...], ... }
    """
    client = Client(api_key=GEMINI_API_KEY)
    
    response = await client.aio.models.generate_content(
        model="gemini-2.5-flash",
        contents=f"Create a blueprint for this app: {user_prompt}",
        config=types.GenerateContentConfig(
            system_instruction=BLUEPRINT_PROMPT,
            temperature=0.2,  # low = more consistent/predictable output
        )
    )
    
    # Clean and parse the response into a Python dictionary
    raw_text = response.text.strip()
    
    # Remove markdown code blocks if Gemini adds them anyway
    if raw_text.startswith("```"):
        raw_text = raw_text.split("```")[1]
        if raw_text.startswith("json"):
            raw_text = raw_text[4:]
    
    try:
        blueprint = json.loads(raw_text)
        print("✅ Blueprint created successfully!")
        return blueprint
    except json.JSONDecodeError:
        print("⚠️ Could not parse JSON, returning raw text")
        return {"error": "Could not parse blueprint", "raw": raw_text}