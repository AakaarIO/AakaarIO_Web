# utils/llm_provider.py
# Purpose: Single interface for all LLM calls in the Blueprint Agent.
# Every sub-module calls this — never the Gemini SDK directly.
# Handles retry, backoff, and token safety automatically.
#
# Provider: BLUEPRINT_PROVIDER = gemini | openrouter | auto (default).
# auto uses Gemini when GEMINI_API_KEY looks like a real Gemini key (AIza…),
# otherwise OpenRouter with Arix's key and model (OPENROUTER_API_KEY,
# BLUEPRINT_OPENROUTER_MODEL or ARIX_MODEL). Either way usage is metered (app/ace).

import asyncio
import json
import logging
import os
import re
from typing import Optional

import httpx
from google.genai import Client, types
from app.core.config import ARIX_MODEL, GEMINI_API_KEY, OPENROUTER_API_KEY
from app.ace import adapters as ace_adapters  # usage metering (app/ace)
from app.ace.models import now as _ace_now

# Model names
GEMINI_FLASH  = "gemini-2.5-flash"   # fast + cheap — use for simple tasks
GEMINI_PRO    = "gemini-2.5-flash"   # same model, kept for interface clarity

# Retry settings
MAX_RETRIES   = 3
RETRY_DELAY   = 5  # seconds between retries
MAX_TOKENS    = 8000  # token guard — truncate prompts over this

OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
log = logging.getLogger("aakaario.blueprint.llm")


def blueprint_provider() -> str:
    """Which provider the Blueprint agent uses: 'gemini' or 'openrouter'."""
    choice = (os.getenv("BLUEPRINT_PROVIDER") or "auto").strip().lower()
    if choice in ("gemini", "openrouter"):
        return choice
    gemini_ok = (GEMINI_API_KEY or "").strip().strip("\"'").startswith("AIza")
    return "gemini" if gemini_ok or not OPENROUTER_API_KEY else "openrouter"


def openrouter_model() -> str:
    return (os.getenv("BLUEPRINT_OPENROUTER_MODEL") or ARIX_MODEL).strip()


class LLMProviderInterface:
    """
    Single interface for all Gemini LLM calls.
    All Blueprint Agent sub-modules must use this class.
    Never call the Gemini SDK directly from a sub-module.
    """

    def __init__(self, model: str = GEMINI_FLASH):
        self.provider = blueprint_provider()
        self.model = model if self.provider == "gemini" else openrouter_model()
        self.client = Client(api_key=GEMINI_API_KEY) if self.provider == "gemini" else None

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

        if self.provider == "openrouter":
            raw = await self._openrouter(prompt, system_instruction, temperature)
            return self._clean_json(raw) if expect_json else raw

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

                # A daily quota cannot recover within seconds, so retrying only
                # wastes time and credits. Stop and say what happened.
                if is_rate_limit and ("per day" in error_msg or "perday" in error_msg):
                    raise Exception(f"[LLMProvider] Daily AI quota used up, try again later: {e}")

                if attempt < MAX_RETRIES - 1:
                    wait = RETRY_DELAY * (attempt + 1)
                    print(f"[LLMProvider] Attempt {attempt+1} failed: {e}. Waiting {wait}s...")
                    await asyncio.sleep(wait)
                    continue

                raise Exception(f"[LLMProvider] All {MAX_RETRIES} attempts failed: {e}")

    async def _openrouter(self, prompt: str, system_instruction: Optional[str], temperature: float) -> str:
        """One chat completion on OpenRouter (Arix's key), with the same retry policy."""
        messages = ([{"role": "system", "content": system_instruction}] if system_instruction else []) + [{"role": "user", "content": prompt}]
        # Reasoning off, as for Arix: this is structured fill-in work, and a
        # reasoning model can spend its whole budget thinking before it answers.
        payload = {"model": self.model, "messages": messages, "temperature": temperature, "max_tokens": 4000,
                   "reasoning": {"enabled": False}}
        headers = {"Authorization": f"Bearer {OPENROUTER_API_KEY}", "Content-Type": "application/json",
                   "HTTP-Referer": "https://aakaar.io", "X-Title": "AakaarIO Blueprint"}
        last: Exception | None = None
        for attempt in range(MAX_RETRIES):
            started = _ace_now()
            try:
                async with httpx.AsyncClient(timeout=90.0) as client:
                    res = await client.post(OPENROUTER_URL, json=payload, headers=headers)
                ace_adapters.report_openrouter(self.model, "blueprint", (system_instruction or "") + prompt, response=res, started_at=started)
                if res.status_code in (401, 403):
                    raise Exception(f"OpenRouter rejected the key (HTTP {res.status_code}) — check OPENROUTER_API_KEY")
                # A daily limit cannot recover in seconds: stop, don't retry (same as Gemini above).
                if res.status_code == 429 and any(w in res.text.lower() for w in ("per-day", "per day", "perday")):
                    raise Exception(f"[LLMProvider] Daily AI quota used up, try again later: OpenRouter HTTP 429: {res.text[:200]}")
                if res.status_code >= 400:
                    raise Exception(f"OpenRouter HTTP {res.status_code}: {res.text[:200]}")
                text = (res.json()["choices"][0]["message"].get("content") or "").strip()
                if not text:
                    raise Exception("OpenRouter returned an empty answer")
                return text
            except httpx.HTTPError as e:
                ace_adapters.report_openrouter(self.model, "blueprint", "", error=e, started_at=started)
                last = e
            except Exception as e:  # noqa: BLE001 — classified above, retried below
                last = e
                if "rejected the key" in str(e) or "Daily AI quota used up" in str(e):
                    break
            if attempt < MAX_RETRIES - 1:
                wait = RETRY_DELAY * (attempt + 1)
                log.warning("[LLMProvider] OpenRouter attempt %s failed: %s. Waiting %ss…", attempt + 1, last, wait)
                await asyncio.sleep(wait)
        if last is not None and "Daily AI quota used up" in str(last):
            raise last
        raise Exception(f"[LLMProvider] All {MAX_RETRIES} attempts failed: {last}")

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