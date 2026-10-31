# ACE — Database schema

SQLModel tables, created by `app/ace/migrate.py` (no Alembic in this codebase). All money is in integer **pico** units (10⁻¹² USD or INR); credits are integers. Timestamps are naive UTC, like the rest of billing.

## Ledger: `billing_credit_events` (existing, extended)

| Column | Meaning |
|---|---|
| `kind` | grant · reserve · capture · release · refund · reversal · adjustment · expiry; legacy: usage · topup · estimate |
| `credits` | Change in **available** credits |
| `reserved_delta` | Change in **reserved** credits |
| `balance_after`, `reserved_after` | Wallet state after the row (NULL on rows before ACE) |
| `wallet_id`, `task_id`, `reservation_id`, `reference_id` | Links (`reference_id` = payment id for paid grants) |
| `idempotency_key` | **UNIQUE**. Replays return the first row |
| `meta` | JSON (source, approver, outcome …) |

Invariants: Σ`credits` (excluding estimates) = wallet available; Σ`reserved_delta` = wallet reserved. **Append-only** is enforced by a database trigger (SQLite `RAISE(ABORT)`, Postgres PL/pgSQL).

Added by migration: the 8 columns above, `UNIQUE INDEX ix_billing_credit_events_idempotency`, `INDEX ix_billing_credit_events_task`.

## ACE tables

| Table | Key columns and constraints |
|---|---|
| `ace_wallets` | `owner_id` UNIQUE; `available_credits ≥ 0`, `reserved_credits ≥ 0` (CHECK); lifetime_granted/consumed; `version` |
| `ace_tasks` | id `tsk_…`, `trace_id`, `idempotency_key` UNIQUE; owner/user/workspace/project; action, task_type, complexity, status; estimated/reserved/actual/captured/released/uncaptured/refunded credits; estimated/actual/billed cost (pico); pinned `policy_version`, `fx_version`, `fx_micro`; outcome; `breakdown` JSON (settlement record); heartbeat/started/completed/settled |
| `ace_estimates` | `task_id` UNIQUE; intent, complexity, agents, est. fresh/cached/output tokens, route, est. cost, est. credits, max credits, confidence, `estimator_version`, signals |
| `ace_reservations` | `task_id` UNIQUE, `idempotency_key` UNIQUE; reserved/captured/released (CHECK captured + released ≤ reserved); status HELD · SETTLED · RELEASED; expires_at |
| `ace_invocations` | `invocation_key` UNIQUE; task, agent, provider, model, provider_request_id; status SUCCEEDED · FAILED · UNCERTAIN; usage_source PROVIDER · ESTIMATED · NONE; fresh/cached/output tokens; price id/version/source (BOOK · FALLBACK); FX; actual cost USD/INR; billed cost; `billable` |
| `ace_model_prices` | UNIQUE(provider, model, version); pico-USD per fresh/cached/output token; status ACTIVE · RETIRED · DRAFT; `verified`; effective_from/until |
| `ace_fx_rates` | UNIQUE(base, quote, version); `rate_micro` (INR per USD × 10⁶); status |
| `ace_credit_policies` | `version` UNIQUE; `inr_per_credit_pico`, `min_credits_per_task`, rounding, `cost_basis` ACTUAL · PROFILE, `basis_profile`, `fallback_price`, `reservation_ttl_minutes`, `failure_policy` JSON; status DRAFT · APPROVED · RETIRED; approver |
| `ace_adjustments` | `idempotency_key` UNIQUE; wallet, task, type, credits, reason, approved_by, balance before/after |

## Mapping to the brief's entities

| Brief | Here |
|---|---|
| credit_wallets | `ace_wallets` |
| credit_ledger | `billing_credit_events` (one ledger, extended) |
| usage_tasks / usage_estimates / credit_reservations / model_invocations | `ace_tasks` / `ace_estimates` / `ace_reservations` / `ace_invocations` |
| model_price_books | `ace_model_prices` + `ace_fx_rates` |
| plan_entitlements | `app/billing/pricebook.py` (already versioned per account through `price_book_version`) |
| usage_adjustments | `ace_adjustments` |

## Migration safety

Everything is additive: new tables, new nullable columns (or `NOT NULL DEFAULT 0`), new indexes, the trigger. Nothing is dropped or rewritten. Wallets are built on first use from the existing ledger sum, so balances carry over exactly. Re-running is a no-op. Tested on SQLite (every test) and Postgres 17 (concurrency test).
