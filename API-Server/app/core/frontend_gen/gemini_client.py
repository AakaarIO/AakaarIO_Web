# app/core/frontend_gen/gemini_client.py
# Purpose: Gemini access for the UI + backend generators.
#
# This is now a thin adapter over LLMProviderInterface so there is exactly ONE
# implementation of retry/backoff, the token guard and cost tracking in the
# codebase. The signatures are unchanged, so every existing caller keeps working.

from typing import AsyncIterator

from app.core.config import GEMINI_API_KEY
from app.core.llm.provider import ModelTier, TIER_MODELS, llm

# Kept for callers that still reference these names.
RATE_LIMIT_WAIT_SECONDS = 5
MAX_RATE_LIMIT_RETRIES = 2

GENERATION_TIER = ModelTier.MID
GENERATION_TEMPERATURE = 0.7


async def call_gemini(prompt: str, *, agent: str = "frontend_gen") -> str:
    """
    Send a prompt to Gemini and return the raw text response.

    Retries, backoff and the token budget guard are handled by the provider.
    Raises LLMError when the call cannot be completed.
    """
    response = await llm.complete(
        prompt,
        tier=GENERATION_TIER,
        temperature=GENERATION_TEMPERATURE,
        agent=agent,
    )
    return response.text


async def stream_gemini(prompt: str) -> AsyncIterator[str]:
    """
    Stream the response token by token.

    Streaming is not part of the provider interface (it has no single response
    to validate or retry), so it talks to the SDK directly — but it resolves
    its model from the same tier table.
    """
    from google.genai import Client, types

    client = Client(api_key=GEMINI_API_KEY)

    async for chunk in await client.aio.models.generate_content_stream(
        model=TIER_MODELS[GENERATION_TIER],
        contents=prompt,
        config=types.GenerateContentConfig(temperature=GENERATION_TEMPERATURE),
    ):
        if chunk.text:
            yield chunk.text
