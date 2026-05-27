# app/core/frontend_gen/gemini_client.py
# Purpose: Makes Gemini API calls for the UI generator.
#          Handles rate limiting (429) with automatic retry + wait.

import asyncio  # asyncio.sleep = async version of time.sleep

from google.genai import Client, types
from app.core.config import GEMINI_API_KEY


# Gemini free tier = 15 requests per minute
# If we hit 429, wait this many seconds before retrying
RATE_LIMIT_WAIT_SECONDS = 5
MAX_RATE_LIMIT_RETRIES = 2


async def call_gemini(prompt: str) -> str:
    """
    Sends prompt to Gemini and returns raw text response.
    Automatically retries up to 2 times if rate limited (429).

    Raises:
        Exception: if all retries exhausted or non-429 error occurs
    """
    client = Client(api_key=GEMINI_API_KEY)

    for attempt in range(MAX_RATE_LIMIT_RETRIES + 1):  # 0, 1, 2
        try:
            response = await client.aio.models.generate_content(
                model="gemini-2.5-flash",
                contents=prompt,
                config=types.GenerateContentConfig(
                    temperature=0.7,
                )
            )
            return str(response.text)

        except Exception as e:
            error_message = str(e).lower()

            # Check if this is a rate limit error
            is_rate_limit = "429" in error_message or "rate" in error_message or "quota" in error_message

            if is_rate_limit and attempt < MAX_RATE_LIMIT_RETRIES:
                wait_time = RATE_LIMIT_WAIT_SECONDS * (attempt + 1)  # 5s, 10s
                print(f"[gemini_client] Rate limited — waiting {wait_time}s (attempt {attempt + 1})")
                await asyncio.sleep(wait_time)
                continue  # try again

            # Not a rate limit error, or retries exhausted — raise it
            raise


async def stream_gemini(prompt: str):
    """
    Streams Gemini response token by token.
    This is a Python async generator — it yields chunks as they arrive.

    Usage:
        async for chunk in stream_gemini(prompt):
            send chunk to frontend

    Yields:
        str: each text chunk as Gemini produces it
    """
    client = Client(api_key=GEMINI_API_KEY)

    # generate_content_stream = streaming version of generate_content
    async for chunk in await client.aio.models.generate_content_stream(
        model="gemini-2.5-flash",
        contents=prompt,
        config=types.GenerateContentConfig(
            temperature=0.7,
        )
    ):
        # Each chunk has a .text attribute with the new tokens
        if chunk.text:
            yield chunk.text