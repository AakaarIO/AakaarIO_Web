# ACE — Pricing configuration

## Where each setting lives

| Setting | Source | Changed by |
|---|---|---|
| Plans: INR and USD list prices, included credits, top-up rates | `app/billing/pricebook.py` (versioned, `VERSION`; accounts keep their `price_book_version`) | Code release (price book v2) |
| Model token prices | `ace_model_prices` (versioned, effective dates) | `POST /api/v1/app/admin/credits/price-books` |
| FX (internal cost only) | `ace_fx_rates` (versioned) | `POST /api/v1/app/admin/credits/fx` |
| Credit conversion and failure rules | `ace_credit_policies` (DRAFT → APPROVED) | `POST …/policies`, `POST …/policies/{v}/approve` |
| Top-up checkout | env `TOPUP_CHECKOUT_ENABLED` (default **off**) | Deployment config, after commercial approval |
| AI rate limit | env `AI_RATE_LIMIT` (default `20/minute;300/day`) | Deployment config |
| Operators | env `ACE_ADMIN_UIDS` (comma-separated user ids) | Deployment config |

## Seeded values (planning assumptions, `verified = false`)

| Model | $/M fresh | $/M cached | $/M output |
|---|---|---|---|
| anthropic/claude-haiku-4-5 | 1.00 | 0.10 | 5.00 |
| anthropic/claude-sonnet-5 | 2.00 | 0.20 | 10.00 |
| reference/routed | 1.84 | 0.184 | 9.20 |
| reference/lean | 1.40 | 0.14 | 7.00 |

- FX: ₹96 per USD (`fx-2026-09-19-planning`).
- Policy: `credit-policy-2026-10-draft` (DRAFT): ₹1.29/credit, ACTUAL cost basis, minimum 1 credit, ceiling rounding, Sonnet 5 fallback, 30-minute reservation TTL.

**Not seeded:** the models actually in use (`google/gemini-flash-lite-latest`, `google/gemini-2.5-flash`, the OpenRouter Arix model). Publish their verified vendor prices before launch; until then they're priced with the fallback and reported in reconciliation.

## Plans (price book `2026-10-17.1`)

| Plan | INR / month | USD / month | Credits | Top-up |
|---|---|---|---|---|
| Start | ₹0 | $0 | 500 one-time | — |
| Starter | ₹1,999 | $24.99 | 1,500 | ₹3.50 |
| Builder | ₹7,499 | $99 | 2,500 | ₹3.40 (proposed plan) |
| Pro | ₹15,000 | $199 | 6,000 | ₹3.25 |
| Max | ₹24,999+ | $339 | 10,000+ | ₹3.00 |
| Enterprise | ₹50,000+ | $2,499 | 8,000 base (contract) | contract |
| Ecosystem | ₹1,20,000+ | $4,249 | 12,000 base (contract) | contract |

- USD prices are their own list prices, never converted from INR (tested). Proposed USD top-up rates ($0.046 / $0.043 / $0.039) are **not** configured: USD top-ups aren't sold.
- Builder isn't in the brief's table but is in the published price book, so it's kept.

## Currency and payments

- Credits carry no currency. Orders carry their currency and paise amounts; GST is computed separately; gateway fees are never part of AI cost.
- **Online checkout is INR only (Razorpay).** USD plans are request-access. Selling in USD needs a provider account that supports international cards and USD settlement (Razorpay International or a second processor). Until one is configured, no USD payment is accepted, and none is faked.
- Credits are granted only inside the verified-payment fulfilment (`checkout._fulfil`), keyed on the order id: a replayed webhook or a second verify grants once.

## Before production

1. Publish verified prices for every model in use.
2. Choose the cost basis (see CREDIT_CALCULATION.md), create the policy, and **approve** it. Production refuses to reserve or settle until a policy is approved.
3. Set `ACE_ADMIN_UIDS`.
4. Enable `TOPUP_CHECKOUT_ENABLED` only after the top-up rates are approved.
