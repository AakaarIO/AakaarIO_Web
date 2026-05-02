import asyncio
import sys
sys.path.append(".")

from dotenv import load_dotenv
from pathlib import Path
from os.path import join
from os import getenv

load_dotenv(join(Path("."), '.env'))

from google.genai import Client, types

async def test():
    key = getenv("GEMINI_API_KEY")
    print(f"Key loaded: {key[:8]}...")  # only shows first 8 chars for safety
    
    client = Client(api_key=key)
    response = await client.aio.models.generate_content(
        model="gemini-2.5-flash",
        contents="Say hello in one sentence",
    )
    print("Gemini response:", response.text)

asyncio.run(test())