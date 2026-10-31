# ACE — Architecture

The AakaarIO Credit Engine (ACE) is the only code that changes a credit balance. Agents and endpoints ask ACE for a budget, report their model calls, and report an outcome; ACE decides every amount.

## Flow

```
request ─► AIUser gate (sign-in, per-user rate limit, account active)       app/core/ai_guard.py
        ─► @metered(action)                                                 app/ace/guard.py
             ├─ Prompt Intelligence: intent, complexity, features, context  app/ace/intelligence.py
             ├─ Workload estimate: tokens → cost → credits; maximum budget
             ├─ begin(): account + wallet, pin policy/FX, Task + Estimate,
             │           RESERVE max credits (402 + shortfall if it can't)  app/ace/engine.py, wallet.py
             ├─ handler runs; EVERY model call → record_invocation()        app/ace/metering.py
             │      Gemini: app/core/llm/provider.py, utils/llm_provider.py
             │      OpenRouter: arix_agent.py, arix_page.py                 app/ace/adapters.py
             └─ finish(outcome): CAPTURE measured credits (≤ reservation),
                                 RELEASE the rest, receipt; idempotent
response ◄─ X-ACE-Task-Id, X-Credits-Charged

Boss runs: reserve in workflow.create(), bind metering in advance() (its own
thread), checkpoint between steps (BLOCKED "budget" + PAUSED task), settle in
transition() on COMPLETED / FAILED.                                         app/agents/boss/workflow.py

jobs (daemon thread, idempotent): re-settle stuck SETTLING tasks, follow Boss
runs, settle dead requests, expire unapproved pauses, reconcile wallets.    app/ace/jobs.py
```

## Components

| Module | Responsibility |
|---|---|
| `models.py` | ACE tables: wallets, tasks, estimates, reservations, invocations, model prices, FX, policies, adjustments |
| `migrate.py`, `seed.py`, `db.py` | ACE tables, ledger columns and unique index, append-only trigger, seed (planning prices, ₹96 FX, DRAFT policy); shares the billing engine |
| `wallet.py` | The single money primitive: `apply()` = conditional UPDATE + ledger row, keyed |
| `calc.py` | Integer arithmetic: invocation cost, FX conversion, credits (rounded once per task) |
| `config.py` | Active policy (APPROVED; DRAFT only outside production), FX, price in force at a time, fallback pricing |
| `intelligence.py` | Intent/complexity classification and the workload estimate (deterministic, no model call) |
| `metering.py`, `adapters.py` | Per-context task binding; provider usage → invocation rows (PROVIDER / ESTIMATED / NONE) |
| `engine.py` | begin, checkpoint, extend, finish, retry_settlement, cancel, refund, receipt |
| `guard.py` | `@metered` decorator for FastAPI endpoints, stream settlement, receipt headers |
| `admin.py`, `api.py`, `reports.py` | Operator actions (audited), HTTP routes, read models |
| `jobs.py` | Recovery and reconciliation loop |

## Boundaries

- **One ledger.** `billing_credit_events` is the ledger for every credit movement: legacy grants, ACE holds, captures, releases, refunds, adjustments. `ace_wallets` is the lockable balance derived from it; the reconciliation job proves they agree.
- **One wallet per billing account.** There is no workspace model; `workspace_id` = the account owner.
- **ORION is separate.** Nova queries and automation runs use `billing_usage_events` allowances (`checkout.record_meter`); Data Belt is metered inside ORION. None of them touch credits (tested).
- **Payments stay in `app/billing`.** Razorpay fulfilment calls `ace.wallet.grant()` inside its existing exactly-once transaction.
