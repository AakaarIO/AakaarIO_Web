# from anthropic import AsyncAnthropic

from app.core.llm.provider import llm, ModelTier

from . import clean_json, CODE_GEN_PROMPT


# --- FUNCTION 1: GEMINI ---
async def gemini_generate(prompt: str) -> dict[str, str]:
    """
    Legacy AI-Canvas chat generator.
    Goes through LLMProviderInterface like every other agent, so it picks up the
    shared retry/backoff, token guard and cost tracking.
    """
    response = await llm.complete(
        prompt,
        tier=ModelTier.MID,
        system_instruction=CODE_GEN_PROMPT,
        temperature=0.3,
        agent="ai.canvas",
    )
    return clean_json(response.text)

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
