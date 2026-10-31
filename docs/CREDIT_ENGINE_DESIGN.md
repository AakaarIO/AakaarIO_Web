# Credit Engine — Design

Status: proposed · Owner: platform/billing · Closes: security review F6 (AI calls are gated but never charged) and F18 (unverified trial credits)

Sources: `Doc/Aakaario_Pricing_Architecture.docx` §7, §11, §14, §17–18, and the workbook sheets *Inputs*, *LLM Cost Model*, *Credit Model* and *Unit Economics*. Every constant below comes from them, unless it is marked **proposed**.

---

## 1. What the pricing documents require

| # | Requirement | Source |
|---|---|---|
| R1 | Credits measure **AI workload, not rupees**. Customer prices must survive model changes. | Doc §7, §15 |
| R2 | Flow: request → estimate → **show a range** → execute → **measure actual** → deduct actual | Doc §7; *Credit Model* |
| R3 | The engine blends **prompt tokens, output tokens, complexity, number of agents and retry probability**, and never uses raw character count | *Credit Model* note |
| R4 | Task sizes: small 1–3, normal 5–15, large 15–40, complex 40–100+ | Doc §7 |
| R5 | **Per-task credit ceiling** set by the user, to prevent surprise burn | Doc §7 |
| R6 | Append-only **ledger** of credit events (task id, estimated range, actual credits, model mix, cost) as the single source of truth | Doc §17 |
| R7 | **Provider-agnostic cost table** (per-model token rates, cache discounts, FX), versioned, updatable without deploys | Doc §18 |
| R8 | Savings from templates, caching, batch and routing **lower our cost without changing customer credits** | *Credit Model* |
| R9 | Free tier: credits are **one-time**, **staged** (100 at signup, 400 after verification), cheap models, **daily caps** | Doc §11 |
| R10 | Margin guardrail: alert when a plan's trailing 30-day margin falls under 10% | Doc §18 |
| R11 | Nova AI (ORION) is sold as a **query quota**, separate from AI credits | Doc §10, §14 |

## 2. Where the code is today

| Piece | State |
|---|---|
| Ledger: `billing/models.py` `CreditEvent`, `service.record_usage` | ✅ Append-only. Per-user lock, no overdraft, idempotent per `task_id`, has `model_mix` / `cost_inr`. **Never called.** |
| Price book `CREDIT_TASKS` (the R4 ranges) | ✅ Published on the pricing page. Not used for charging. |
| `economics.COST_PER_CREDIT`, `margin_alerts` | ✅ Exist. Starved of data: no usage rows. |
| Gate `core/ai_guard.py` (F6) | ⚠️ Sign-in, per-user rate limit, `balance > 0`. **Deducts nothing.** A 1-credit account gets 300 calls a day. |
| Token capture | ⚠️ `llm/provider.py` records tokens into a process-wide `cost_tracker`: no user, no request. Arix (OpenRouter, direct `httpx`) records nothing. `gemini_client.call_gemini` returns text only. |
| Models in use | Gemini `flash-lite-latest` (all tiers by default); Arix on a free OpenRouter model. The documents price Anthropic Haiku/Sonnet/Opus. **R1 is what makes this mismatch safe** (§4). |
| Trial | 500 credits granted at account creation, no verification. **F18:** free accounts can be farmed. |

## 3. Architecture

```
            ┌──────────────── request ────────────────┐
 endpoint → │ 1 Classify   action → task size (§5)    │
            │ 2 Estimate   range + ceiling (§5)       │
            │ 3 Reserve    HOLD ceiling in ledger      │──► 402 if balance < ceiling
            │ 4 Execute    every model call → Meter    │──► abort at ceiling
            │ 5 Settle     credits = f(measured) (§4)  │
            │              USAGE actual, RELEASE rest  │
            └──────────────────────────────────────────┘
                     │                         │
              Rate card (§6)           Ledger (CreditEvent)
         reference weights,         grant · hold · usage ·
         per-model $ rates, FX      release · estimate
                                            │
                                 margin_alerts · daily caps · budget breaker
```

Components (new code in **bold**):

1. **`billing/meter.py`**: a per-request `ContextVar` meter. Every model call adds `{agent, model, fresh_in, cached_in, out}`.
2. **`billing/rates.py`**: the versioned rate card: reference weights, `TOKENS_PER_CREDIT`, per-model provider prices, FX.
3. **`billing/engine.py`**: `estimate(action)`, the `charge(...)` context manager (reserve → settle → release), and `credits_for(meter)`.
4. `service.py`: add the ledger kinds `hold` and `release`, and an `idempotency_key`.
5. `ai_guard.py`: keeps sign-in and the rate limit; the `balance > 0` check is replaced by the reservation.
6. Provider adapters report usage into the meter (Gemini `usage_metadata`; OpenRouter `usage`).

## 4. The credit formula: how prompt size and behaviour become credits

### 4.1 Weighted tokens (prompt size)

Each model call's tokens are weighted by the **reference** price ratios. These are the workbook's *Routed* profile, $1.84 / $0.184 / $9.20 per M, normalised to fresh input:

| Token type | Weight | Why |
|---|---|---|
| Fresh input (prompt, context sent new) | **1.0** | baseline |
| Cached input (reused prompt prefix) | **0.1** | cache reads cost 10% of input (doc §7) |
| Output (generated tokens) | **5.0** | output is about 5× input and about 75% of LLM cost |

```
weighted = Σ over every model call in the task ( fresh_in × 1.0 + cached_in × 0.1 + output × 5.0 )
credits  = max( 1, ceil( weighted / TOKENS_PER_CREDIT ) )        TOKENS_PER_CREDIT = 7,300
```

**Calibration (checked against the workbook).** Applying the formula to the workbook's own task estimates, with its 20% Boss/retry overhead and 30% template output saving, gives:

| Task size | Workbook credits | Engine credits |
|---|---|---|
| Small (6K fresh / 25K cached / 1.2K out) | 2 | **2.1** |
| Normal (20K / 100K / 8K) | 10 | **9.5** |
| Large (50K / 300K / 24K) | 28 | **27.0** |
| Complex (120K / 800K / 70K) | 70 | **73.2** |

At the Routed rates, 7,300 weighted tokens cost $0.0134 × ₹96 = **₹1.29**, exactly the workbook's blended cost per credit. Pro sells a credit at ₹2.50, so the documented margin is preserved.

**Why reference weights and not the real bill (R1, R8).** Credits are computed from the tokens the request consumed, priced at the reference card, whatever model actually served it. If Gemini flash-lite (much cheaper than the reference) does the work, the customer pays the same credits and the saving is margin. If an expensive model is used, the margin guardrail (§8) flags it. Customer prices therefore never move when we change providers, and the real ₹ cost is still recorded (`cost_inr`, from §6 provider rates) for the finance loop.

### 4.2 Behaviour rules (prompt behaviour)

The formula measures tokens; these rules decide **which tokens count** and add the multipliers R3 requires.

| Behaviour | Rule | Effect for the user |
|---|---|---|
| **Long prompt / big context** (pasting a whole codebase, long history) | Counted as fresh input, linearly. Rejected *before* dispatch above the plan's `max_prompt_tokens` (proposed: Start/Starter 30K, Pro 120K, Max 200K) and above 90% of the model context (exists). | Pay for what you send; a runaway paste fails fast and free. |
| **Stable / repeated prompt prefix** | Served from the provider cache and counted at 0.1. | Iterating on the same project is cheap. |
| **Verbose output** (full files instead of diffs) | Output weighted ×5. Templates and diff edits (R8) cut output tokens. | Edits cost less than regeneration. |
| **Multi-agent tasks** (Blueprint → Backend ‖ Frontend → Boss) | Every agent's calls go into the same meter under one `task_id`, so agents add up naturally. | One charge per task, not per agent. |
| **Quality-gate retries** (Boss rejects and re-runs) | Charged up to **+20%** of the first attempt's weighted tokens (the workbook's overhead assumption); anything beyond is absorbed. | Customers don't pay for our bad first drafts. |
| **Transient retries** (429 / 503 / timeouts inside the provider client) | **Never** charged; the failed attempt's tokens are dropped from the meter. | Provider flakiness is free. |
| **Failed task** (model error, invalid output, nothing usable) | Full **release**, 0 credits. | Pay for results only. |
| **Blocked by guardrails** (prompt safety rejects before the model) | 0 credits; counts toward the rate limit. | Free, but can't be used to spam. |
| **Stream abandoned** (client disconnects) | Settle on the produced tokens. | Pay for what was generated. |
| **Very small action** (one-word rename) | Minimum **1 credit**. | Stops "many tiny calls" rounding to zero. |
| **Hits the ceiling mid-generation** | The meter crosses the reserve, the call is cancelled, and **ceiling** credits are charged (never more). | No surprise burn (R5). |

## 5. Estimate and ceiling (R2, R5)

The estimate is shown before execution; the ceiling is the hard cap and the reservation.

| Action (endpoint) | Task size | Range shown | Default ceiling (= hold) |
|---|---|---|---|
| Arix edit `/design/arix`, `/blueprint/followups` | small | 1–3 | 3 |
| `/design/generate`, `/generate-ui`, `/generate-ui/jsx`, `/generate-ui/stream`, `/backend/generate`, `/blueprint/generate`, `/agents/blueprint` | normal | 5–15 | 15 |
| Arix page build (`is_page_request`), `/generate-full` (2 model calls) | large | 15–40 | 40 |
| `/agents/pipeline`, Boss runs | complex | 40–100 | 100 |

- **Estimator:** `estimate(action, prompt)` = task-size range, refined by `estimate_tokens(prompt)` for the input part. Boss (`task_decomposer`) supplies its own per-stage estimate for complex runs and writes the existing `record_estimate` row.
- **Ceiling:** the default is the task size's maximum. The user can lower it per task (R5); Pro and above can raise it up to a plan cap.
- **Show before running:** small and normal tasks run immediately and the range is shown inline. Large and complex tasks show the range and need a confirm click (the Boss workflow already has an approval step).

## 6. Rate card (R7)

The rate card is versioned data with effective dates. Phase 1 keeps it in `pricebook.py` under its `VERSION`; Phase 2 moves it to a DB table so it can change without a deploy.

```python
RATE_CARD = {
  "version": "2026-10",
  "reference": {"w_fresh": 1.0, "w_cached": 0.1, "w_output": 5.0, "tokens_per_credit": 7300},
  "fx_inr_per_usd": 96,                      # workbook planning rate
  "models": {                                # $ per M tokens: fresh, cached, output (actual bill → cost_inr)
    "gemini-flash-lite-latest": (..., ..., ...),   # fill from Google's price page
    "gemini-3.8-flash":         (1.50, 0.15, 7.50),
    "gemini-3.1-pro":           (2.00, 0.20, 12.00),
    "claude-haiku-4-5":         (1.00, 0.10, 5.00),
    "claude-sonnet-5":          (2.00, 0.20, 10.00),
    "claude-opus-5":            (5.00, 0.50, 25.00),
  },
  "unknown_model": "claude-sonnet-5",        # price an unlisted model pessimistically
}
```

## 7. Ledger and settlement

The ledger gains two new kinds: `hold` (negative: reserves credits) and `release` (positive: returns unused credits). `balance()` already sums every kind except `estimate`, so a hold reduces spendable credits immediately.

```
reserve:  lock_user → balance ≥ ceiling ? insert HOLD(-ceiling, key) : 402
settle:   lock_user → insert USAGE(-actual, model_mix, cost_inr) + RELEASE(+ceiling) ; same transaction
release:  lock_user → insert RELEASE(+ceiling)                     ; failures, blocked, cancelled
sweep:    every 5 min: HOLDs older than 15 min with no settle → RELEASE (server crash)
```

- **Idempotency:** `idempotency_key = request id` (or `task_id` for Boss), so a retried HTTP request never double-holds or double-charges. `record_usage` already de-duplicates by `task_id`.
- **Concurrency:** everything runs under the existing `lock_user`, so two parallel calls can't both spend the last credits.
- **Audit:** every row keeps `plan_id`, `model_mix` (tokens per model per agent), `cost_inr` and the rate-card version, which together give the per-task cost data the document asks for in Weeks 1–3.

## 8. Limits and guardrails

| Guard | Rule | Source |
|---|---|---|
| Per-task ceiling | §5 | R5 |
| Daily credit cap per account | proposed: Start 100, Starter 300, Pro 1,500, Max 2,500 | R9 / abuse |
| Rate limit | 20/min, 300/day per user (exists, `AI_RATE_LIMIT`) | F6 |
| Global AI budget | `AI_DAILY_BUDGET_INR`; when reached, AI endpoints answer 503 "paused", and admins are alerted | proposed |
| Margin guardrail | `margin_alerts()` fed by real `cost_inr`; flag plans under 10% and users whose cost exceeds their revenue | R10 |
| Free tier | Start: **100 credits on signup and 400 after email verification** (OTP, Google or reset); Lean routing; daily cap | R9, F18 |

## 9. Security properties

- **Server-measured only.** Token counts come from the provider response, never from the client. A missing usage block is billed at `estimate_tokens(prompt)` for input plus the ceiling's share for output, which is pessimistic.
- **No free-call window.** The hold happens before any model call; a balance under the ceiling returns 402 with no tokens spent.
- **No overdraft or race.** All money changes happen under one per-user lock and one transaction.
- **No double charge.** Idempotency keys on hold and usage.
- **No farming.** Staged trial credits require verification; daily caps and the global budget bound the worst case even if a bug slips through.
- **Prompt injection can't change price.** Charges depend only on measured tokens and the server-side task size, never on model output.

## 10. Worked examples (Pro plan)

| Request | Measured tokens (fresh / cached / out) | Weighted | Credits |
|---|---|---|---|
| "Make the hero button blue" (Arix edit) | 5,800 / 18,000 / 600 | 5,800 + 1,800 + 3,000 = 10,600 | **2** |
| Same edit, 40K-token codebase pasted into the chat | 45,800 / 18,000 / 600 | 50,600 | **0**: the estimate (7) exceeds the small-task ceiling (3), so it's refused before dispatch with "too large for a quick edit, run it as a normal task". Re-run as normal: **7** |
| New pricing page (`/generate-ui`) | 18,000 / 90,000 / 7,500 | 18,000 + 9,000 + 37,500 = 64,500 | **9** |
| Same page, model times out once then succeeds | first attempt dropped | 64,500 | **9** (retry free) |
| Full app (`/agents/pipeline`), Boss rejects backend once | 130K / 760K / 66K = 536,000, + retry 30,000 (under the 20% cap of 107,200) | 566,000 | **78** |
| Model returns invalid JSON twice, request fails | — | — | **0** (released) |

## 11. Rollout

| Phase | Scope | Exit criteria |
|---|---|---|
| **1 · Meter and ledger** | `meter.py`; provider, Gemini-client and OpenRouter usage capture; `hold`/`release`; `charge()` on all 11 endpoints; flat charge = task-size midpoint (2/10/28/70); release on failure; F18 staged trial | Every AI call writes a usage row with tokens and `cost_inr`; no call without a hold |
| **2 · Measured credits** | Switch settlement to the §4 formula; retry rules; ceiling abort on streams; estimate shown in the UI | Beta: credits per task within ±15% of the published ranges |
| **3 · Guardrails** | Daily caps, global budget breaker, margin alerts wired, rate card in the DB | Monthly margin report by plan from ledger data (doc §17) |
| **4 · Recalibrate** | Replace the workbook token estimates with beta measurements; re-fit `TOKENS_PER_CREDIT` | Price book v2 (doc §22, Month 4) |

Phase 1 alone closes F6 and F18. Phases 2–3 deliver the document's "estimate → actual" model.

## 12. Test plan

- Formula: the four calibration rows of §4.1 reproduce within ±5%; minimum 1; ceiling clamp.
- Ledger: hold → settle → balance; hold → release; sweep releases stale holds; idempotent replays; two parallel requests with credits for one → exactly one 200, one 402.
- Behaviour: transient-retry tokens not billed; quality retries capped at +20%; failed or blocked tasks free; abandoned stream billed on produced tokens; oversize prompt rejected before dispatch.
- Free tier: unverified account = 100 credits, verification grants 400 exactly once.
- Regression: the existing F6 tests (anonymous 401, no credits 402, rate limit 429) keep passing.

## 13. Decisions needed

1. Phase-1 flat charge at task-size **midpoints** (2/10/28/70), or at minimums (1/5/15/40)?
2. `max_prompt_tokens` and daily caps per plan (§4.2, §8): accept the proposed numbers?
3. Staged trial 100 + 400 after verification (doc §11), or keep 500 and require verification first?
4. Global `AI_DAILY_BUDGET_INR` value.
5. Gemini flash-lite and OpenRouter model prices for the rate card. Not in the workbook; take them from the vendor pages.
