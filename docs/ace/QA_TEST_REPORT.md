# ACE — QA test report

Run on 2026-10-31, branch `test` with uncommitted ACE changes, Windows, Python 3.13, SQLite 3 and Postgres 17 (local test cluster on :5434).

## Results (executed)

| Suite | Result |
|---|---|
| Full API-Server pytest (`tests/`, excluding script-style files and `tests/integration`) | **606 passed, 0 failed** (14 subtests), 20m18s. Includes the Postgres concurrency test (`ACE_TEST_PG_URL` set) |
| `tests/test_ace.py` alone | 53 passed + 1 Postgres test passed |
| Script-style tests (blueprint_agent, blueprint_units, boss_pipeline, followup_questions, frontend_agent, security_regressions) | 6 of 6 exit 0 |
| UI-Server `next build` | Compiled; 27 of 27 static pages incl. `/settings`, `/admin/credits`, `/backend-generate` |
| ESLint on new/changed UI files | 0 new errors (usePresence/page.js pre-existing ref warnings unchanged) |

Before ACE the same pytest selection was 552 passed. The 54 new tests are `test_ace.py`. Existing tests changed to match deliberate behaviour changes:
- `test_addons.py` fixture sets `TOPUP_CHECKOUT_ENABLED=true` (top-ups are now off by default).
- No assertion was weakened.

## Brief §23 numeric scenarios

| Scenario | Test | Result |
|---|---|---|
| A: 1,500 → reserve 100, use 74, release 26 → 1,426 | `test_A_…` | pass |
| B: 150, two concurrent 100 reservations → one succeeds, 50 left | `test_B_…` (SQLite), `test_concurrent_reservations_on_postgres` (10 threads) | pass |
| C: $0.010 + $0.020 + $0.005 = $0.035, aggregated once | `test_C_three_calls_aggregate_once`, `test_C_rounding_is_once_per_task…` | pass |
| D: reserve 100, fail before a billable call → captured 0, released 100 | `test_D_…` | pass |
| E: completion ×3 → one settlement, one capture | `test_E_…` (3 concurrent threads) | pass |
| F: Nova consumes 100 queries → quota −100, build credits unchanged | `test_F_…` | pass |

## Brief §22 coverage

| # | Scenario | Covered by |
|---|---|---|
| 1–5, 7 | Wallet creation, trial grant, recurring grant, balance, no negative, isolation | `TestWallet`, `TestApiSecurity` |
| 6 | Credit expiry | **N/A**: no expiry policy is enforced yet (price-book rollover rules are marked `enforced: False`) |
| 8–14 | Reservation: success, insufficient, release, extension, duplicate, concurrent, expiry recovery | `TestReservation`, Scenario B |
| 15–24 | Metering: token categories, multiple providers/calls/agents, failed call, missing usage, estimated fallback, price version | `TestMetering`, `test_metered_endpoint_end_to_end` (real provider path) |
| 25–35 | Settlement: success, partial, pre-execution failure, duplicate completion/settlement, partial/full refund, platform failure, timeout, retry, release | `TestSettlement` (7 outcome rules), Scenarios D/E, recovery tests |
| 36–43 | Currency | USD list prices fixed, saved FX, top-up paise maths, top-up gate, production policy gate. **Not covered:** live INR/USD purchase (needs live Razorpay; INR flow is covered by existing fake-Razorpay tests), currency-specific invoices (no invoice module exists), gateway-fee separation (structural, no code path mixes them) |
| 44–47 | ORION separation | Scenario F, `TestOrionSeparation` |
| 48–53 | Security | `TestApiSecurity`, `test_ledger_is_append_only…`, existing webhook tests |

## Defects found and fixed during QA

1. **New users' Boss runs were refused with 0 credits.** Boss doesn't pass the AI gate, so the trial was never granted. Fixed: `engine.begin` ensures the account exists.
2. **Settlement under contention returned a half-way receipt** to duplicate callers. Fixed: duplicates wait for the final result.
3. **ACE's migration called `create_all` for all tables,** which failed on Postgres because of a pre-existing `token` FK type bug. Fixed: ACE creates only its own tables.
4. **Engine-readiness was keyed by `id()`,** which can be reused across engines. Fixed: marked on the engine object.
5. **The legacy debit had lost `model_mix` / `cost_inr` columns** (margin guardrail input). Fixed.

## Not executed (requires live services)

- Real Gemini and OpenRouter calls: covered by a stubbed client on the real provider code path, not by live traffic.
- Live Razorpay payment and webhook (no keys in this environment; fake-Razorpay tests cover signature, replay, tamper and concurrency).
- USD payments (not supported online; documented).
- Browser end-to-end of the new screens (build verified; not exercised in a browser).
- Beta calibration (P90 estimation error) needs real usage data.
