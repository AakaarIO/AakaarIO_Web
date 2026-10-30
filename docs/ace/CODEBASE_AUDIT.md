# ACE — Codebase Audit

Scope: `API-Server/` (FastAPI, Python 3.13) and `UI-Server/` (Next.js, JavaScript), at commit `de2f03b` on `test`. ORION (`Orion/`) is a separate product with its own billing, and is covered only where the two products meet (§3.8).

## 1. Architecture as found

| Concern | What exists | Where |
|---|---|---|
| Web framework | FastAPI; routers mounted in `app/cai.py`, prefix `/api/v1/app/...` | `app/api/__init__.py`, `app/*/api.py` |
| ORM / DB | **SQLModel** (SQLAlchemy 2). SQLite by default (`Database/database.db`); Postgres via `psycopg` in the platform compose stack | `app/models/__init__.py`, `app/core/config.py` |
| Migrations | **No Alembic.** `SQLModel.metadata.create_all` at import, plus hand-written additive migrations (`migrate_user_columns`, `migrate_canvas_columns`, `app/deployer/migrate.py`) | `app/cai.py` |
| Auth | HS256 JWT with token versioning (F8), `require_user` / `CurrentUser`; per-account, no tenant/workspace model | `app/core/deps.py`, `app/core/jwt_utilities.py` |
| Platform admin | **None.** ORION's SSO token has an `admin` flag that nothing sets | — |
| Workspace | **None for billing.** Billing is per account (`BillingAccount.user_id`). Team roles exist only on Maintenance projects (`maint_members`) | `app/billing/models.py`, `app/maintenance/models.py` |
| Projects | Several id spaces: Site Host / Deployer projects, Maintenance projects, Boss runs (`boss-<slug>-<hex>`), Blueprint `project_id` | per module |
| Payments | **Razorpay**, mature: server-priced orders, signature verify, payment re-fetch, amount/currency checks, webhook dedupe (`billing_provider_events`), one-time fulfilment. INR online; USD is request-access only | `app/billing/checkout.py`, `payments.py` |
| Price book | Versioned Python data (`VERSION = 2026-10-17.1`): plans with distinct INR and USD prices, credits, top-up rates, add-ons, ORION packages, `CREDIT_TASKS` ranges | `app/billing/pricebook.py` |
| Credit ledger | `billing_credit_events`: append-only by convention; kinds grant / estimate / usage / topup / expire | `app/billing/models.py` |
| Credit writes | Trial grant `service.account()`; plan credits `checkout._fulfil_plan`; top-ups `checkout._fulfil`; `service.record_usage` / `record_estimate` (**never called**) | `service.py`, `checkout.py` |
| Credit reads | `service.balance()` (sum of the ledger), used only by `core/ai_guard.py`; `/pricing/me`, `/pricing/me/ledger` | |
| Concurrency | `service.lock_user`: a no-op UPDATE on the billing row, which takes a row lock (PG) or the write lock (SQLite) | `service.py` |
| ORION metering | `billing_usage_events` (meters `nova_queries`, `automation_runs`) with allowances from add-ons, `record_meter`. **Already separate from credits** | `checkout.py` |
| Economics | `COST_PER_CREDIT`, `margin_alerts`: present, **never called**, no data | `app/billing/economics.py` |
| AI gate (F6) | Sign-in, per-user rate limit, `balance > 0`. **Deducts nothing.** Not applied to Boss runs | `app/core/ai_guard.py` |
| Background jobs | **No queue in the API-Server.** In-process daemon threads, with DB lease/claim loops (Maintenance scheduler) and per-run threads (Boss) | `app/maintenance/scheduler.py`, `app/agents/boss/workflow.py` |
| Audit | `audit_events` with DB-level immutability triggers (SQLite and Postgres) | `app/services/audit_service.py` |
| Frontend billing | Pricing page; Settings → `BillingCard.jsx` (plan, credits, add-ons, orders); Razorpay Checkout.js | `UI-Server/app/pricing`, `app/settings` |
| Tests | pytest: 552 tests plus 6 script-style; isolated SQLite per test; `TestClient` | `API-Server/tests` |

## 2. Model-call inventory (everything ACE must meter)

| # | Path | Provider | Usage reported today |
|---|---|---|---|
| 1 | `app/core/llm/provider.py` `LLMProviderInterface.complete` / `stream` / `complete_json` (all app agents: Boss, specialists, Blueprint v2, design, backend, generate-full, readme) | Gemini (`google-genai`) | Input/output tokens are **estimated from characters** (`estimate_tokens`); only `cached_content_token_count` is read from `usage_metadata`. Written to a process-wide in-memory `cost_tracker` with no user, task or price |
| 2 | `utils/llm_provider.py` `LLMProviderInterface.generate` (Blueprint v1 agents used by `/blueprint/*`) | Gemini | **Nothing** |
| 3 | `app/core/frontend_gen/arix_agent.py` `run_arix` | OpenRouter (direct `httpx`) | **Nothing** (the response's `usage` block is ignored) |
| 4 | `app/core/frontend_gen/arix_page.py` `_chat` (research and page build) | OpenRouter | **Nothing** |
| 5 | `app/core/llm/prompt_cache.py` (Gemini CachedContent create) | Gemini | Cache storage is billed by Google per hour; not attributed |

Entry points that spend tokens: the 11 F6 endpoints (`design`, `generate_full`, `backend`, `blueprint`, `agents`) and **Boss runs** (`/api/v1/app/boss/runs`: start, approve, retry), which run on a background thread (`asyncio.run` in `threading.Thread`). **New threads don't inherit `contextvars`**, so Boss metering needs an explicit task binding.

## 3. Findings and risks

1. **Credits are never deducted** (F6 is open). With 500 trial credits, an account gets unlimited model calls under the rate limit.
2. **Token counts are estimates**, not provider usage (inventory #1), and three call paths report nothing (#2–#4). Any billing built on today's tracker would be wrong.
3. **Boss runs bypass the AI gate entirely.** They're authenticated and rate-limited, but have no credit check.
4. **Two balance fields.** `User.credits` (default 250) is a dead column that nothing reads or writes; the ledger is the real balance. ACE won't use the column (left in place, documented; dropping it is a later destructive migration).
5. **No platform-admin identity.** Admin APIs need one; ACE introduces an operator allow-list (`ACE_ADMIN_UIDS`), plus audit events.
6. **No migration framework.** New tables come from `create_all`; new columns on existing tables need additive, idempotent migrations in the existing style.
7. **SQLite stores `NUMERIC` as floating point.** Money is therefore stored as **integers in fixed micro-units** (§4), never as REAL or float.
8. **ORION separation already holds.** Nova and automation are metered in `billing_usage_events` and never touch credits; ACE keeps it that way and proves it with tests.
9. **Top-up checkout is live** whenever Razorpay keys are set. The brief requires it **off until commercial approval**, so ACE adds `TOPUP_CHECKOUT_ENABLED` (default off).
10. **USD checkout isn't available online** (INR rails only); it's request-access. ACE keeps that and documents the provider requirement (§4 of PRICING_CONFIGURATION).
11. **Price-book plan list differs from the brief's table:** the code also has a published **Builder** plan (₹7,499 / 2,500 credits). It's kept, not silently removed.
12. **Pre-existing: the schema can't be created on a fresh Postgres.** `app/models/user.py` `Token.owner` is a VARCHAR foreign key to the UUID `user.uid`; Postgres rejects it (`DatatypeMismatch`), so `create_all` in `app/cai.py` fails on an empty Postgres database. It was found while running ACE's Postgres concurrency test. ACE's migration now creates only its own tables, so ACE doesn't depend on it, but **the API-Server can't boot on a new Postgres database until `Token.owner` is typed to match `user.uid`** (see DEPLOYMENT_RUNBOOK).
13. **Feature entitlements aren't enforced on Boss runs** (the feature matrix says Start has no Boss agent). ACE checks the account status and credits; plan feature gating is a product decision and is left as is (reported, not changed).

## 4. Decisions (and why)

| Decision | Reason |
|---|---|
| ACE is a new package `app/ace/`, independent of agents. Agents only call `ace.metering.record_invocation(...)` through the provider adapters | Brief §1, §17; agents can't mutate wallets |
| **One ledger: `billing_credit_events` is extended, not duplicated** (new columns `reservation_id`, `reserved_delta`, `balance_after`, `reserved_after`, `idempotency_key` UNIQUE, `reference_id`, `meta`). Its `credits` column remains "change in available credits", so legacy rows still sum to the right balance | Brief: "do not create duplicate wallet systems"; zero data migration risk |
| A new `ace_wallets` row is the **lockable, constrained balance** (`available ≥ 0`, `reserved ≥ 0`), changed only by conditional `UPDATE … WHERE available >= n` in the same transaction as the ledger insert. Wallets bootstrap from the ledger sum; a reconciliation job checks wallet = Σ ledger | Atomic, DB-enforced, no negative balance on SQLite or Postgres |
| Wallet scope = the billing account. `workspace_id` is stored as the account owner's id | No workspace model exists (§1); keeps one wallet per billing account |
| Money in **integer pico-units** (1e-12 USD/INR); token prices in pico-USD per token; credits are integers; conversion rounds **once per task** (ceil, minimum per policy) | Exact on SQLite and Postgres; brief §8 |
| Model price book, FX and the credit-conversion policy are **DB tables, versioned**, seeded from the brief; every invocation stores the price version and FX used | Brief §5, §8 |
| A conversion policy must be **APPROVED** before production settlement; seeded as DRAFT | Brief §4, §8 |
| Plans/entitlements stay in the existing versioned `pricebook.py` (with `price_book_version` per account) | Already versioned and grandfathered; a second plan table would duplicate it |
| Jobs use the existing in-process lease pattern (DB claim + thread), not a new queue | No queue exists; adding Redis/BullMQ (a Node library) to a Python service isn't justified |
| Admin = `ACE_ADMIN_UIDS` allow-list; every admin money change is audited, needs a reason, and is idempotent | No admin model exists |

## 5. Roadmap

| Phase | Deliverable |
|---|---|
| 2 Data model | `app/ace/models.py` tables, ledger column migration, immutability trigger, seeds |
| 3 Core | wallet service (bootstrap, grant, reserve, extend, capture, release, refund, adjust), idempotency, calculation |
| 4 Metering | invocation recorder; provider hooks (#1–#4 with real `usage_metadata` / OpenRouter `usage`), prompt intelligence, estimator |
| 5 Settlement | task state machine, settle/cancel/fail policies, recovery and reconciliation jobs |
| 6 Billing | top-up gate, Razorpay grants through ACE (idempotent on payment id), INR/USD handling as documented |
| 7 ORION | separation tests (Nova, automation, Data Belt meters) |
| 8 API and UI | `/api/v1/app/credits/*`, `/api/v1/app/admin/credits/*`, Credits page, cost preview, admin screen |
| 9 QA | unit, API, concurrency (SQLite and Postgres), scenarios A–F |
| 10 Docs | the `docs/ace/*` set |
