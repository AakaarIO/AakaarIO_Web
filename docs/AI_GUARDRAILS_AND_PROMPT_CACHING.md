# AI guardrails and prompt caching

This note records what the API server did before this change, what it does now, and what was deliberately left alone.

API routes, JSON response shapes, authentication, billing, the editor's edit format, and the agent pipeline are unchanged. A normal request such as "Build a CRM for my bakery" is still sent to the model and still returned through the same endpoint. The differences are how untrusted text is fenced, how leaked credentials are removed from model output, and how a repeated static prompt prefix is reused.

## Before

| Area | What was already there |
| :--- | :--- |
| Prompt injection | `app/utils/prompt_safety.py` stripped control characters, escaped boundary markers, cut user text at 4,000 characters, and logged phrases such as "ignore previous instructions". It never blocked a request. |
| Where that ran | The JSX prompt builder and the blueprint intent classifier and entity extractor. |
| Where it did not run | Backend prompts, canvas prompts, README prompts, the legacy canvas chat (`gemini_generate`), Arix chat and page planning, and the streaming Gemini client. User text was interpolated raw. |
| Output checks | None. A model could echo a live API key and it was returned as-is. |
| Provider calls | `LLMProviderInterface.complete()` enforced a token ceiling, retried rate limits, and parsed JSON. `stream_gemini` called the Gemini SDK directly and skipped that ceiling. |
| Prompt caching | Not implemented. Every call resent the full design system, coding standards, and system prompt. |
| Intent cache | The blueprint classifier cached a classification for 24 hours in Redis when Redis was up. The in-memory fallback never expired and grew without a cap. The cache key was a hash of the raw string, so extra spaces missed. |
| A second safety module | `API-Server/utils/prompt_safety.py` is an older copy used only by `API-Server/agents/`. It was not the path the running app uses. |

## Now

| Area | What changed |
| :--- | :--- |
| One provider path | `complete()` and the new `stream()` both fence a raw `=== USER REQUEST ===` block, enforce the token ceiling, try the prompt cache, and redact credential-shaped output. `call_gemini` and `stream_gemini` both go through that path. |
| User text | Backend user-request blocks are fenced at send time if the builder left them raw. The JSX builder was already fenced, and that prompt text is not rewritten. Canvas prompts, README descriptions, and the legacy canvas chat wrap the user text in the same `[USER_INPUT_START]` / `[USER_INPUT_END]` markers and add the existing boundary instruction. Arix sanitizes the request and chat history (control characters, marker escape, length cap) and still logs injection phrases. It does not reject the turn, and its system prompt is unchanged. |
| Output | `apply_output_guardrail` replaces only high-confidence live credentials (Google, OpenAI, Anthropic, OpenRouter, GitHub, AWS, Slack). Generated JSX and other source text are returned unchanged. |
| Explicit Gemini cache | When the stable system instruction plus the prefix before `=== USER REQUEST ===` is at least 4,096 characters, the provider creates a Gemini cached-content entry (TTL 1 hour) and later calls send only the dynamic suffix. The cache stores the same prefix the model used to receive inline. |
| Cache failure | If the model rejects caching, the prefix is too small, or a cached handle is invalid, the call is sent again as the original full prompt. Generation does not fail because caching failed. Set `PROMPT_CACHE_ENABLED=0` to skip caching entirely. |
| OpenRouter cache | Arix adds an Anthropic-style `cache_control` breakpoint on the system message only when `ARIX_MODEL` contains `claude`, `anthropic`, or `gemini`. The default Cohere model keeps the original string messages. |
| Intent cache | In-memory entries now expire after 24 hours and the map is capped at 512. Leading, trailing, and repeated whitespace share one key. Redis behavior is unchanged. |
| Cost record | `CostTracker` also stores `cached_tokens` from the Gemini usage metadata. Existing totals for input and output tokens are still present. |

## What was not changed

- HTTP routes, status codes, and response fields.
- Rate limits. No new limit was added, so a client that could call generate before can still call it.
- Injection policy. Suspicious text is logged and fenced, not rejected, which is the same policy as before. A false positive cannot turn a real product request into an error.
- Blueprint relationship mapping, API planning, schema planning, auth, billing, and the editor's allowed edit fields.
- The older `API-Server/utils/prompt_safety.py` module. The running server uses `app/utils/prompt_safety.py`.
- Arix's system prompt wording and the JSON edit contract the editor applies.

## Where this lives

| Piece | File |
| :--- | :--- |
| Fence, sanitize, output redaction | `API-Server/app/utils/prompt_safety.py` |
| Gemini prefix cache and OpenRouter breakpoints | `API-Server/app/core/llm/prompt_cache.py` |
| Shared completion and stream | `API-Server/app/core/llm/provider.py` |
| Intent result cache TTL | `API-Server/app/agents/blueprint/intent_classifier.py` |
| Tests | `API-Server/tests/test_ai_guardrails.py` |
| How to run the tests | `API-Server/tests/scripts/run_ai_guardrails.sh` |
| Test-case list | `docs/AI_GUARDRAILS_TEST_CASES.md` |
