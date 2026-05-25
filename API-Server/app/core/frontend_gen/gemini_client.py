# app/core/frontend_gen/gemini_client.py
# Purpose: Makes the actual Gemini API call for the UI generator.
#          Separate from the existing AI Canvas gemini_generate() 
#          because we need different settings and no system instruction.

from google.genai import Client, types
from app.core.config import GEMINI_API_KEY


async def call_gemini(prompt: str) -> str:
    """
    Sends the assembled prompt to Gemini and returns the raw text response.
    
    At this stage (Day 2) we return the raw response including ```jsx fences.
    Day 3 (code_parser.py) will strip the fences and return clean JSX.

    Raises:
        Exception: if Gemini API call fails — caught in the endpoint
    """
    client = Client(api_key=GEMINI_API_KEY)

    response = await client.aio.models.generate_content(
        model="gemini-2.5-flash",
        contents=prompt,
        config=types.GenerateContentConfig(
            temperature=0.7,   # higher = more creative UI variety
        )
    )

    return str(response.text)