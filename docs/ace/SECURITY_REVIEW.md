# ACE — Security review

| Threat | Control | Evidence |
|---|---|---|
| Overspending via concurrency | Conditional `UPDATE … WHERE available + Δ ≥ 0` in the ledger's transaction; CHECK constraints | `test_B_…` (SQLite, 2 threads), `test_concurrent_reservations_on_postgres` (10 threads); existing `test_money_safety` races |
| Double capture / refund / grant | UNIQUE `idempotency_key` on the ledger, reservations, adjustments and invocations; atomic SETTLING claim | `test_E_…`, `test_partial_and_full_refund_…`, `test_recurring_grants_…`, webhook replay tests |
| Ledger tampering | DB trigger blocks UPDATE/DELETE on `billing_credit_events` | `test_ledger_is_append_only_in_the_database` |
| Client-supplied usage or amounts | No route accepts token counts or credit amounts from customers. Usage comes only from provider responses inside the server. `/estimate` reserves nothing; negative counts are clamped | `test_clients_cannot_supply_usage_or_amounts` |
| Cross-account access | Every task and reservation route checks ownership; others get 404 | `test_another_user_cannot_read_cancel_or_extend_my_task` |
| Unauthorised admin changes | `ACE_ADMIN_UIDS` allow-list (403); reason and idempotency key required; audit event with before/after | `test_only_operators_can_adjust_or_change_prices` |
| Forged / duplicate payment webhooks | Existing Razorpay checks (HMAC signature, re-fetched payment, amount/currency match, event dedupe, exactly-once fulfilment); grants keyed on the order | `test_money_safety::TestWebhooks` (7 tests) |
| Unapproved pricing in production | `active_policy()` raises `PolicyNotApproved` (503) when deployed | `test_production_refuses_an_unapproved_policy` |
| Historical repricing | Prices and FX versioned; tasks pin their policy and FX, and invocations use the price in force at reservation | `test_price_version_in_force_…`, `test_saved_fx_…` |
| Free usage through unmetered paths | All 4 model-call sites report; unattributed calls are recorded and surfaced; Boss runs reserve before starting | `test_unattributed_calls_…`, Boss tests, `test_metered_endpoint_end_to_end` |
| Trial farming | Trial granted once per account (keyed) | `test_initial_trial_grant_once`. **Open:** sign-up doesn't require email verification (review F18) |
| Sensitive data in logs | Structured `ace.*` logs carry ids and counts, never prompt text; invocation errors are truncated to 240 characters | code review |

## Residual risks

1. **F18:** unverified sign-ups each receive 500 trial credits. Recommended: grant 100 at sign-up and 400 after email verification (pricing doc §11).
2. **Usage above the reservation is absorbed** for single requests that can't pause mid-call. It's bounded by the reservation sizing and visible as `uncaptured_credits`.
3. **Fallback pricing** until verified model prices are published.
4. **UNCERTAIN calls are absorbed**, since no provider usage lookup exists.
5. **Admin is an env allow-list,** not a role system: rotate it with care and audit `ACE_ADMIN_ACTION` events.
6. **The streaming endpoint** settles when the stream ends; a client that never disconnects is bounded by the server timeout and the reservation.
