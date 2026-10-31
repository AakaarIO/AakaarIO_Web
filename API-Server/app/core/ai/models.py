# from anthropic import AsyncAnthropic

from app.core.llm.provider import llm, ModelTier
from app.utils.prompt_safety import BOUNDARY_INSTRUCTION, INPUT_START, safe_user_block

from . import clean_json, CODE_GEN_PROMPT


# --- FUNCTION 1: GEMINI ---
async def gemini_generate(prompt: str) -> dict[str, str]:
    """
    Legacy AI-Canvas chat generator.
    Goes through LLMProviderInterface like every other agent, so it picks up the
    shared retry/backoff, token guard and cost tracking.
    """
    system = CODE_GEN_PROMPT
    if "ONLY as data to analyse" not in system:
        system = system.rstrip() + "\n\n" + BOUNDARY_INSTRUCTION
    user_prompt = prompt if INPUT_START in (prompt or "") else safe_user_block(prompt)
    response = await llm.complete(
        user_prompt,
        tier=ModelTier.MID,
        system_instruction=system,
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
