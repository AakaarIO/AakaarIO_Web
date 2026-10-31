# utils/llm_provider.py
# Purpose: Single interface for all LLM calls in the Blueprint Agent.
# Every sub-module calls this — never the Gemini SDK directly.
# Handles retry, backoff, and token safety automatically.

import asyncio
import json
import re
from typing import Optional
from google.genai import Client, types
from app.core.config import GEMINI_API_KEY
from app.ace import adapters as ace_adapters  # usage metering (app/ace)
from app.ace.models import now as _ace_now

# Model names
GEMINI_FLASH  = "gemini-2.5-flash"   # fast + cheap — use for simple tasks
GEMINI_PRO    = "gemini-2.5-flash"   # same model, kept for interface clarity

# Retry settings
MAX_RETRIES   = 3
RETRY_DELAY   = 5  # seconds between retries
MAX_TOKENS    = 8000  # token guard — truncate prompts over this


class LLMProviderInterface:
    """
    Single interface for all Gemini LLM calls.
    All Blueprint Agent sub-modules must use this class.
    Never call the Gemini SDK directly from a sub-module.
    """

    def __init__(self, model: str = GEMINI_FLASH):
        self.model = model
        self.client = Client(api_key=GEMINI_API_KEY)

    async def generate(
        self,
        prompt: str,
        system_instruction: Optional[str] = None,
        temperature: float = 0.2,
        expect_json: bool = True
    ) -> str:
        """
        Sends prompt to Gemini with retry and backoff.

        Args:
            prompt: the user prompt to send
            system_instruction: optional system prompt
            temperature: 0.0 = deterministic, 1.0 = creative
                         Blueprint tasks use low temp (0.1-0.3) for consistency
            expect_json: if True, strips markdown fences from response

        Returns:
            Raw text response from Gemini

        Raises:
            Exception if all retries exhausted
        """
        # Token guard — truncate if too long
        if len(prompt) > MAX_TOKENS * 4:  # rough char estimate
            prompt = prompt[:MAX_TOKENS * 4]
            print(f"[LLMProvider] Prompt truncated to {MAX_TOKENS} tokens")

        config = types.GenerateContentConfig(
            temperature=temperature,
            system_instruction=system_instruction
        )

        for attempt in range(MAX_RETRIES):
            started = _ace_now()
            try:
                response = await self.client.aio.models.generate_content(
                    model=self.model,
                    contents=prompt,
                    config=config
                )
                raw = str(response.text).strip()
                fresh, cached, out, source = ace_adapters.gemini_usage(
                    getattr(response, "usage_metadata", None), (system_instruction or "") + prompt, raw)
                ace_adapters.report_success("google", self.model, "blueprint", fresh, cached, out, source,
                                            request_id=getattr(response, "response_id", None), started_at=started)

                if expect_json:
                    raw = self._clean_json(raw)

                return raw

            except Exception as e:
                ace_adapters.report_failure("google", self.model, "blueprint", e, started_at=started)
                error_msg = str(e).lower()
                is_rate_limit = "429" in error_msg or "quota" in error_msg

                if attempt < MAX_RETRIES - 1:
                    wait = RETRY_DELAY * (attempt + 1)
                    print(f"[LLMProvider] Attempt {attempt+1} failed: {e}. Waiting {wait}s...")
                    await asyncio.sleep(wait)
                    continue

                raise Exception(f"[LLMProvider] All {MAX_RETRIES} attempts failed: {e}")

    def _clean_json(self, text: str) -> str:
        """Strips markdown code fences from JSON response."""
        text = text.strip()
        # Remove ```json ... ``` or ``` ... ```
        pattern = r"```(?:json)?\s*(.*?)```"
        match = re.search(pattern, text, re.DOTALL)
        if match:
            return match.group(1).strip()
        return text

    async def generate_json(
        self,
        prompt: str,
        system_instruction: Optional[str] = None,
        temperature: float = 0.2
    ) -> dict | list:
        """
        Calls Gemini and parses response as JSON.
        Returns parsed dict or list.
        Raises ValueError if response is not valid JSON.
        """
        raw = await self.generate(
            prompt=prompt,
            system_instruction=system_instruction,
            temperature=temperature,
            expect_json=True
        )

        try:
            return json.loads(raw)
        except json.JSONDecodeError as e:
            # Try extracting JSON from text
            match = re.search(r"\{.*\}|\[.*\]", raw, re.DOTALL)
            if match:
                return json.loads(match.group(0))
            raise ValueError(f"[LLMProvider] Could not parse JSON: {e}\nRaw: {raw[:200]}")