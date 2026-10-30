# ACE — Credit calculation

## Per invocation (exact, integer)

```
cost_usd_pico = fresh_tokens × fresh_price + cached_tokens × cached_price + output_tokens × output_price
```

Prices are pico-USD per token: $X per million tokens = X × 10⁶ pico-USD per token, so every seeded price is an exact integer. Tokens are the provider's own report:

| Provider | Fresh input | Cached input | Output |
|---|---|---|---|
| Gemini (`usage_metadata`) | `prompt_token_count − cached_content_token_count` | `cached_content_token_count` | `candidates_token_count + thoughts_token_count` |
| OpenRouter (`usage`) | `prompt_tokens − prompt_tokens_details.cached_tokens` | `cached_tokens` | `completion_tokens` |

If a provider returns no usage, ~4 characters per token is used and the invocation is marked `ESTIMATED`, which shows in the receipt. Failed and timed-out (`UNCERTAIN`) calls are recorded but **not billable**.

**Price in force:** the version effective when the task was **reserved**, so a price change never alters a running or past task. **Unlisted model:** priced with the policy's `fallback_price` (seeded: Sonnet 5 planning price) and marked `FALLBACK`, never treated as free. Reconciliation lists fallback-priced models so an operator can publish their real price.

## Per task (rounded once)

```
billed_usd_pico = Σ billable invocations' billed cost        (exact; agents and retries are already separate invocations)
billed_inr_pico = round_half_up(billed_usd_pico × fx_micro / 10⁶)    using the FX pinned at reservation
credits         = 0                                           if no billable invocation
                = max(min_credits, ceil(billed_inr_pico / inr_per_credit_pico))   otherwise
captured        = min(credits by the outcome rule, reserved)
released        = reserved − captured
uncaptured      = credits − captured  (usage above the authorised budget: absorbed, never charged)
```

Nothing is multiplied by agent count or retry count after execution; those only shape the **estimate**.

**Cost basis** (policy `cost_basis`):
- `ACTUAL`: billed cost = the served model's price.
- `PROFILE`: billed cost = the same tokens priced at a reference profile (e.g. `reference/routed`, $1.84/$0.184/$9.20). The actual cost is still recorded for margin reporting.

## Worked example (seeded DRAFT policy: ₹1.29/credit, ACTUAL, ₹96/$)

A generation measured at 200,000 fresh + 30,000 output tokens on Sonnet 5:

```
200,000 × 2,000,000 + 30,000 × 10,000,000 = 700,000,000,000 pico-USD = $0.70
$0.70 × 96 = ₹67.20  →  67.20 / 1.29 = 52.09  →  ceil = 53 credits
reserved 100 → captured 53, released 47
```

Reproduced by the smoke run and by `tests/test_ace.py` (exact scenarios use a test policy of ₹0.96/credit, where 1 credit = $0.01).

## The reference-value discrepancy (not silently changed)

The brief's reference values are **not** a uniform ₹1.29 per credit:

| Workload | Reference credits | Reference routed cost | ₹1.29 / credit would give |
|---|---|---|---|
| Small | 2 | ₹2.70 | 2.09 |
| Normal | 10 | ₹12 | 9.30 |
| Large | 28 | ₹35 | 27.13 |
| Complex | 70 | ₹94 | 72.87 |

They are kept as-is: they are the published ranges (`pricebook.CREDIT_TASKS`) and the estimator's reservation bounds. Settlement uses only measured cost and the approved policy. The policy (₹ per credit, cost basis, minimum) is a commercial decision recorded as a versioned row that must be **APPROVED** before production settles anything.

### What the choice of cost basis means today

AakaarIO currently serves Gemini `flash-lite-latest` and a free OpenRouter model. Neither has a price in the workbook, so their usage is priced with the fallback (Sonnet 5 planning rates) until an operator publishes verified prices.
- With **ACTUAL** and real flash-lite prices, most tasks would settle at the 1-credit minimum, because the model is far cheaper than the workbook's routed profile. Credits would then track our cost rather than the published task sizes.
- With **PROFILE = reference/routed** at ₹1.29/credit, customers pay by workload at the workbook's routed rates, whatever model served it. This is the approach in `docs/CREDIT_ENGINE_DESIGN.md`: 1 credit ≈ 7,300 weighted tokens, which reproduces the 2 / 10 / 28 / 70 sizes within ±5%. Cheaper models then become margin.

Choosing between them is part of approving the production policy.

## Estimate (before execution)

`intelligence.estimate(action, prompt, context_tokens)`:
1. Classify intent (CREATE · MODIFY · EXTEND · DEBUG · REFACTOR · REGENERATE · EXPLAIN · PLAN) and complexity (LOW … VERY_HIGH). The inputs are scope words, named features (auth, payments, admin…), pages and entities, the context size and the action's floor. It is not character count: "Explain …" × 40 is LOW, while "Build a full CRM with login, payments and admin" is HIGH.
2. Tokens: (base prompt + user prompt + context) × calls, with a cached share of the base prompt; output by complexity.
3. Cost via the price book, giving the expected credits.
4. Reservation = `ceil(expected × (1 + retry allowance) × 1.5)`, clamped to the published range for the size class (never below expected).

The estimate is stored with `estimator_version`; `/admin/credits/metrics` reports the P90 error (estimate vs actual) for calibration, with a target ≤ 20% once beta data exists.
