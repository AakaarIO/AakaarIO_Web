# ACE — Deployment runbook

## Migration

ACE migrates itself on API start (`app/cai.py` → `app.ace.db.ensure_ready`). It adds the ACE tables, 8 nullable/defaulted ledger columns, two indexes and the append-only trigger, then seeds the price book once. Nothing is dropped. Existing balances carry over: each wallet is built from its account's ledger sum on first use.

**Before the first deploy to a new Postgres database:** fix the pre-existing `token.owner` type (VARCHAR → UUID foreign key; CODEBASE_AUDIT §3.12). Otherwise the app's `create_all` fails on an empty Postgres. This is not caused by ACE.

Back up the database first. Never run against production without approval.

## Configuration checklist

| Variable | Value |
|---|---|
| `ACE_ADMIN_UIDS` | operator user ids |
| `TOPUP_CHECKOUT_ENABLED` | leave unset until top-up pricing is approved |
| `AI_RATE_LIMIT` | default `20/minute;300/day` |
| `ACE_JOBS` | default on; `off` disables the recovery loop (not recommended) |
| `ACE_JOB_INTERVAL_S` | default 60 |
| `RATE_LIMIT_STORAGE_URI` | `redis://…` when running more than one API replica |

Then, as an operator:
1. `POST /admin/credits/price-books` for each model in use, with verified vendor prices.
2. `POST /admin/credits/policies` (choose the cost basis, see CREDIT_CALCULATION.md), then `POST /admin/credits/policies/{version}/approve` with a reason.
3. Check `GET /admin/credits/reconciliation`: no mismatches, and no fallback-priced models.

Until step 2, production answers AI requests with **503 CREDIT_POLICY_NOT_APPROVED**. That's deliberate.

## Operations

| Signal | Where | Action |
|---|---|---|
| Wallet ≠ ledger | `/reconciliation`, log `ACE: … disagree with the ledger` | Incident: freeze adjustments for that account, investigate; never edit the ledger |
| Stuck tasks | `/reconciliation.stuck_tasks` | The job handles them. If they persist, check the logs for `settlement … failed` |
| Fallback-priced models | `/reconciliation.fallback_priced_models` | Publish the model's verified price |
| Uncaptured credits | `/reconciliation.uncaptured_tasks` | Raise that action's reservation bounds (estimator calibration) |
| Estimate P90 > 20% | `/metrics` | Recalibrate `intelligence.py` profiles (bump `ESTIMATOR_VERSION`) |
| Customer dispute | `/admin/credits/wallets/{id}`, `/tasks/{id}` | Refund via `/tasks/{id}/refund` with a reason |

## Rollback

The code can be reverted. The new columns and tables are additive and are ignored by older code, so no data rollback is needed. Note that the old code's `balance()` sums `credits` excluding estimates. ACE's reserve rows reduce `credits` while held, so balances read by old code stay correct for settled tasks. Open reservations would read as spent until they're released, so release or settle them before reverting.

## Verification after deploy

1. `GET /api/v1/app/credits/wallet` for a test account.
2. Run one small AI action and check the `X-Credits-Charged` header and `/credits/tasks/{id}`.
3. `/admin/credits/reconciliation` shows no mismatches.
