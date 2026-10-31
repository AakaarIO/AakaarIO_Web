# ACE — API reference

All routes need `Authorization: Bearer <token>`. Errors are `{"detail": "...", "code": "...", ...extra}`. Plans, subscriptions, top-up checkout, orders and Razorpay webhooks are under `/api/v1/app/pricing/*` (unchanged).

## Customer: `/api/v1/app/credits`

| Method | Path | Returns |
|---|---|---|
| GET | `/wallet` | `{wallet_id, available, reserved, lifetime_granted, lifetime_consumed}` |
| GET | `/ledger?limit=50&before_id=` | `{items: [{id, type, credits, reserved_delta, balance_after, reserved_after, task_id, reservation_id, reference_id, note, at}]}` |
| GET | `/summary` | available, reserved, lifetime totals, this month's consumed/granted, plan |
| GET | `/usage?days=30` | daily credits; by project, action, agent and model; token totals; billed model cost; failed/refunded counts |
| POST | `/estimate` `{action, prompt, context_tokens}` (60/min) | the structured estimate (`taskType, complexity, agents, estimatedInputTokens, estimatedCachedTokens, estimatedOutputTokens, estimatedModelCostUsd, estimatedCredits, maxCredits, creditRange, confidence, breakdown, route`) and `availableCredits`. **Reserves nothing.** |
| GET | `/tasks?limit=&status=` | the caller's tasks |
| GET | `/tasks/{id}` | receipt: estimate, reserved, captured, released, refunded, tokens, every invocation, settlement record |
| POST | `/tasks/{id}/cancel` | settles as `user_cancel` (verified usage charged, rest released) |
| POST | `/tasks/{id}/approve-budget` `{credits}` | extends the reservation atomically; a Boss run paused at its budget resumes |
| GET | `/reservations`, `/reservations/{id}` | the caller's reservations |

Someone else's task or reservation answers **404**. Actions: `design.arix`, `design.arix_page`, `design.generate`, `design.generate_ui`, `design.generate_ui_jsx`, `design.generate_ui_stream`, `backend.generate`, `generate_full`, `blueprint.generate`, `blueprint.followups`, `agents.blueprint`, `agents.pipeline`, `boss.run`.

### Metered endpoints

Every model-spending endpoint (the 11 under `/design`, `/generate-full`, `/backend`, `/blueprint`, `/agents`, plus Boss runs):
- Before it runs: **402** `INSUFFICIENT_CREDITS {required_credits, available_credits, shortfall_credits}` if the maximum budget can't be held. **503** `CREDIT_POLICY_NOT_APPROVED` in production without an approved policy.
- After: response headers `X-ACE-Task-Id` and `X-Credits-Charged` (exposed through CORS), and `X-Credits-Reserved` on streams.
- Mid-task: **402** `BUDGET_EXCEEDED {task_id, reserved_credits, used_credits}` when a multi-step task reaches its budget.

## Operator: `/api/v1/app/admin/credits` (`ACE_ADMIN_UIDS` only, else 403)

| Method | Path | Body / notes |
|---|---|---|
| GET | `/price-books` | models, FX, policies |
| POST | `/price-books` | `{provider, model, version, fresh_input_usd_per_million, cached_input_usd_per_million, output_usd_per_million, verified, note}`. Inserts a new version and retires the previous one |
| PATCH | `/price-books/{id}` | `{status: ACTIVE\|RETIRED}` |
| POST | `/fx` | `{inr_per_usd, version, note}` |
| POST | `/policies` | `{version, inr_per_credit, min_credits_per_task, cost_basis, basis_profile, fallback_price, reservation_ttl_minutes, failure_policy, note}`. Created as DRAFT |
| POST | `/policies/{version}/approve` | `{reason}` |
| POST | `/adjustments` | `{owner_id, credits (±), reason, idempotency_key, task_id?}`; never below zero (402) |
| POST | `/tasks/{id}/refund` | `{credits, reason, idempotency_key}`; settled tasks only, ≤ captured |
| GET | `/wallets/{owner_id}` | wallet, reconciliation, ledger, tasks |
| GET | `/tasks?owner_id=&status=`, `/tasks/{id}` | any task / receipt |
| GET | `/reconciliation` | wallet vs ledger mismatches, stuck tasks, uncaptured usage, unattributed/uncertain calls, fallback-priced models |
| GET | `/metrics?days=30` | estimation error P90, average credits/task, refund share, timeouts, failed calls, estimated-usage calls, cost by agent and model |

Every operator change writes an `ACE_ADMIN_ACTION` audit event (actor, reason, before/after) to the immutable audit log.
