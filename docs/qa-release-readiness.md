# AakaarIO: QA, reliability and release readiness

**Report:** Oct 25, 2026 · Anuj · **Tracker kept by:** the team, update the checkboxes in [§0](#0-action-plan-tracker) as work lands

> **Release verdict: NOT READY.** Two QA rounds fixed 27 reported defects, but deployment, ORION, durable execution and performance gates remain blocked.

This document consolidates QA Round 1 and Round 2 into one engineering blueprint: defect register, system architecture, test strategy and release gates. [§0](#0-action-plan-tracker) turns it into ordered steps with checkboxes. Sections 1–11 are the QA report itself.

> **Payments note (2026-10-25):** the report names Stripe. Stripe is invite-only for new Indian accounts, so it's parked on branch `stripe`. Razorpay is the provider on `test` (see [razorpay-payments.md](razorpay-payments.md)). Wherever the report says "Stripe test mode", the tracker uses Razorpay test mode.

---

## 0. Action plan tracker

Tick a box only when the work is merged on `test` and its evidence (commit, test output or report) is linked. `[~]` means partly done.

### Baseline audit on `test` (2026-10-25)
- HEAD `db9a66c`. Backend pytest: **437 passed, 1 failed** (`test_maintenance.py::TestCrewWorkflow::test_bolt_rejects_what_isnt_code_and_blocks_without_a_model`, failing before today's changes too). Script-style suites were excluded from that run.
- The report's 493 passing tests and its 27 fixes are **not on any pushed branch**. There are no QA commits on `test`, `main`, `aakaarandorion` or `test2`, and spot checks found none of the fixes for BUG-004, 012, 015 or 021. They are most likely uncommitted in the QA working copy.
- The ORION codebase (534 tests) is not on `test`. It came in with `aakaarandorion`.

### Phase 0: source and baseline audit
- [x] Record `test` HEAD and the suite result (above)
- [x] Search pushed branches for the Round 1 and Round 2 fixes (not found)
- [ ] Anuj pushes the Round 1 + 2 fixes as-is to a branch (`qa-fixes`), uncommitted changes preserved
- [ ] Merge `qa-fixes` into `test`, resolving conflicts with the ORION header/warp and Razorpay hardening commits
- [ ] Rerun every suite on the merged commit (pytest, the 6 script suites, 70 editor, 13 discovery) and record the numbers here
- [ ] Fix or explain the failing `test_bolt_rejects_what_isnt_code_and_blocks_without_a_model`
- [x] Locate the ORION source and its test suites, and record its repository and commit (now `Orion/` on `test`, imported in `0f18ae2`)
- [ ] Write `DEFECT_REGISTER.md` with each BUG id → fix commit → regression test

### Phase 1: durable background jobs (gate G6)
- [ ] Inventory every in-process thread: Bolt workflows, Maintenance repairs, the scheduler, the Boss dispatcher fallback
- [ ] Audit what already exists: the outbox/jobs work on `aakaarandorion`, the Celery path in `agent_dispatcher.py`. Pick the queue only after this
- [ ] `BACKGROUND_JOBS_DESIGN.md`: outbox, queue, retry/backoff, dead-letter, job states, cancellation
- [ ] Persist job state (Queued → Running → Succeeded / Failed / Retry / Cancelled) with attempts and errors
- [ ] Move the critical jobs onto it, with a permission recheck at execution time
- [ ] Tests: a restart mid-job resumes or fails clearly; redelivery repeats no side effect; stale jobs are recovered

### Phase 2: PostgreSQL concurrency (gates G2, G7)
- [ ] Docker Postgres for tests (`infra/`), with a pytest marker to run the suite against it
- [ ] Multi-worker race tests: credits spend, usage charging, order fulfilment, rollback approval, domain claim
- [ ] Confirm row/advisory locks behave on Postgres (SQLite hides most races)

### Phase 3: deployment and domain testing (gate G4)
- [ ] Staging environment with a real deployment provider
- [ ] Real build → deploy → DNS TXT proof → SSL journey
- [ ] Failure injection: build, DNS, SSL and provider errors; a stale rollback is refused
- [ ] Browser test of the domain ownership UI
- [ ] `DEPLOYMENT_FAILURE_TESTS.md`

### Phase 4: payment sandbox (gate G2), Razorpay
- [x] Stripe parked on branch `stripe` (invite-only in India)
- [x] Webhook hardening: signature over the raw body, event-id de-duplication, payment re-fetched, 502 so Razorpay retries, live/test key guard, strict ids (`db9a66c`, `TestPaymentSecurity` 11 tests)
- [ ] Razorpay test keys in `API-Server/.env` and the test pass in [razorpay-payments.md §6 A](razorpay-payments.md#6-test-and-go-live-checklists)
- [ ] Renewal paid in test mode, end to end
- [ ] Refunds: `refund.processed` revokes the grant, plus an audited admin refund action
- [ ] Disputes: `payment.dispute.created` marks the order and alerts the team
- [ ] Daily reconciliation: Razorpay payments/settlements vs `billing_orders`
- [ ] `PAYMENT_SANDBOX_REPORT.md`

### Phase 5: ORION (gate G5)
- [ ] Run the 7 broker-dependent tests with a real Celery broker (Redis in Docker)
- [ ] Full pipeline run: source → Data Belt → warehouse/lakehouse → automation
- [ ] Nova AI: find out what exists beyond the `nova_queries` limit, and build or descope it
- [ ] Browser flow for automation, with plan restrictions enforced at run time
- [ ] `ORION_E2E_REPORT.md`

### Phase 6: workspace and identity (gate G3)
- [ ] Authorization matrix: roles × actions (invite, remove, change role, transfer ownership)
- [ ] Tests for member removal, role changes and ownership transfer
- [ ] Account-linking cases (password + Google on the same email)

### Phase 7: performance and security (gates G3, G7)
- [ ] Agree on expected traffic and the p95/p99 targets
- [ ] Benchmark on Postgres with multiple workers. Record the environment and commit SHA in `PERFORMANCE_BASELINE.md`
- [ ] Fix the 2.4 s p95 at concurrency 50
- [ ] Rate limits for shared office IPs: higher limits for the public price book/catalog, or per-user keys when signed in. Trust `X-Forwarded-For` only from the proxy
- [ ] GitHub secret scanning + push protection, gitleaks pre-commit
- [ ] Semgrep or CodeQL in CI, plus Dependabot, `pip-audit` and `npm audit`
- [ ] CSP on the UI (allow `checkout.razorpay.com`)
- [ ] vibe-check scan of staging: no FAIL

### Phase 8: release candidate (gates G1, G8, G9)
- [ ] Full regression on the exact release commit
- [ ] Backup/restore drill, alerting, incident runbook → `RELEASE_RUNBOOK.md`
- [ ] `QA_RELEASE_MATRIX.md` complete
- [ ] `RELEASE_SIGNOFF.md`: gate decisions, accepted risks, owners, approval

### Gates at a glance
| Gate | Area | Status | Moves when |
| :-- | :-- | :-- | :-- |
| G1 | Regression | Partial | Phase 0 merge + Phase 8 rerun |
| G2 | Money safety | Partial | Phase 2 + Phase 4 |
| G3 | Identity and security | Partial | Phase 6 + Phase 7 |
| G4 | Deployment and domains | Blocked | Phase 3 |
| G5 | ORION | Blocked | Phase 5 |
| G6 | Durable execution | Blocked | Phase 1 |
| G7 | Performance | Blocked | Phase 2 + Phase 7 |
| G8 | Operations | Unverified | Phase 8 |
| G9 | Final sign-off | Blocked | All of the above |

---

## Executive summary

| Measure | Result | Note |
| :-- | :-- | :-- |
| Round 1 defects fixed | 14 | Includes BUG-009 and BUG-010 separately |
| Round 2 defects fixed | 13 | Identity, rollback, domain and automation fixes |
| AakaarIO backend tests | 493 passing | Round 2 result (Round 1: 473) |
| ORION tests | 534 passing | 383 unit + 151 integration; 7 broker-dependent failures |

Counts are reported test outcomes and have not been independently rerun.

---

## 1. Unified system architecture

The platform runs in three layers, with AakaarIO and ORION services sharing one data and reliability layer.

| Layer | Components |
| :-- | :-- |
| 1. User & presentation | Build, Templates, Gallery, Deployer IO, Maintenance IO, ORION; authentication, checkout, workspaces, editor, admin dashboard |
| 2. API gateway & security | Authentication, verified email, RBAC, tenant isolation, rate limits, request validation, idempotency, session control, audit logging |
| AakaarIO services | Build & Bolt; Billing & Credits; Deployment & Site Host; Maintenance & Miso; Domains & Workspaces |
| ORION services | CRM; Data Belt; Nova AI; Workforce & Automation; Warehouse & Lakehouse |
| 3. Shared data & reliability | PostgreSQL, transactional ledgers, database locks, durable jobs, idempotency records, schema validation, audit trail, retry/recovery state, tenant-aware storage |
| External integrations | Stripe (now Razorpay); AI providers; deployment providers; DNS / SSL / Email / MCP |
| Operations & QA | Automated regression; metrics, logs, traces; alerts and incident history; release and rollback controls |

**Architecture rule:** the database and backend authorization layer remain authoritative. UI guards improve user experience but must never replace server-side security, transactional integrity or idempotency.

---

## 2. Consolidated defect register: Rounds 1 and 2

All 27 reported defect IDs are listed with their original identifiers and severity. Of the 24 described entries, 3 are Critical, 12 High, 8 Medium and 1 Low. Rows are sorted by severity.

| ID | Severity | Defect | Architectural correction |
| :-- | :-- | :-- | :-- |
| BUG-004 | Critical | Concurrent AI usage overdrew credits | Transactional balance check and per-user lock |
| BUG-005 | Critical | Repeated task usage charged multiple times | Once-per-task charging |
| BUG-015 | Critical | Invited email could obtain an unverified team seat and see project metadata | Verified invitation acceptance and restricted pending view |
| BUG-001 | High | Duplicate add-on/top-up orders | Pending-order protection under user lock |
| BUG-002 | High | Concurrent first-user requests crashed | Race-safe account initialization and single welcome grant |
| BUG-011 | High | Repeated password-reset clicks sent duplicate emails | Locked cooldown check |
| BUG-012 | High | Duplicate sales requests created records/emails | Ten-minute duplicate suppression |
| BUG-016 | High | Seat could be opened by another account sharing the same email | Account-bound seat authorization |
| BUG-018 | High | Password pre-registration takeover followed by Google sign-in | Password disabled for an unverified account |
| BUG-020 | High | Approving an old rollback could undo a newer fix | Revalidate live release before rollback |
| BUG-021 | High | Concurrent rollback approvals both succeeded | Atomic state transition; second request receives 409 |
| BUG-022 | High | Double approval started duplicate Bolt model runs | Atomic task transitions and lease |
| BUG-023 | High | Decline accepted during active publish | Shared lease prevents conflicting transition |
| BUG-025 | High | Domain squatter could lock out the real owner | DNS TXT proof establishes control |
| BUG-026 | High | Publishing 10k warehouse rows took 82 seconds | Bulk insert; reported time reduced to 0.15 seconds |
| BUG-003 | Medium | Malformed signed webhook returned 500 | Invalid body returns 400 |
| BUG-006 | Medium | Canvas WebSocket lacked input/room limits | ID validation, 2 MB cap, 25-person room limit, malformed-message handling |
| BUG-007 | Medium | Missing UI imports crashed dashboard/modals | Imports added |
| BUG-009/010 | Medium | Duplicate authentication requests | Client-side single-flight guard |
| BUG-017 | Medium | Concurrent duplicate invitations caused 500 | Existing seat updated |
| BUG-019 | Medium | Invitation code had no wrong-guess limit | Code burned after five incorrect guesses |
| BUG-024 | Medium | Simultaneous domain claims caused 500 | Clean 409 conflict response |
| BUG-027 | Medium | Automation test runs called real MCP tools; live workflows ignored plan restrictions | Simulated test calls and runtime `can_run` enforcement |
| BUG-008 | Low | Windows editor tests were skipped | Corrected test script pattern |

**Source note:** Round 1 identified 14 defect IDs (BUG-009 and BUG-010 counted separately); Round 2 added 13. BUG-013 and BUG-014 were not described in the source material and are not invented here.

### Shared defect-prevention controls

| Control | Required implementation |
| :-- | :-- |
| Concurrency safety | Database transactions, row/advisory locks where appropriate, conditional updates |
| Duplicate prevention | Idempotency keys, unique constraints and safe repeat responses |
| Identity security | Verified identity, account-bound invitations and explicit authorization |
| Deployment safety | Atomic state transitions, live-release revalidation and deployment leases |
| Domain ownership | DNS proof, ownership verification and controlled transfer |
| AI/task execution | Single execution lease, durable job identity and permission rechecks |
| External side effects | Signed webhook validation, replay protection and reconciliation |
| Data performance | Bulk operations, bounded queries and measured query plans |

---

## 3. Verified functionality and test coverage

Core backend, billing logic and tenant isolation are covered locally; real providers, multi-worker PostgreSQL and full ORION pipelines are not.

| Area | Reported evidence |
| :-- | :-- |
| AakaarIO backend and UI | 493 backend tests, 6 standalone script suites, 70 editor tests and 13 discovery tests passing; changed areas pass lint |
| Billing and payment webhooks | Round 1 covered invalid signatures, tampered amounts, replayed events, concurrent deliveries, browser/webhook races and late failure events. Refunds and renewals untested |
| Tenant and agent isolation | 247 cross-user access attempts found no leaks; Miso's restricted deploy/rollback permissions covered by backend tests |
| Browser journeys | Round 1: sign-up/sign-in/password 30/30; ORION sign-in/account creation 21/21; add-on checkout 13/13; rapid clicks 4/4. Round 2: invitation flow 6/6. Data Belt slice: API 13/13, browser 13/13 |
| ORION | 383 unit and 151 integration tests pass; 7 failures require a Celery broker. Full pipeline execution unverified; no Nova AI backend found beyond a `nova_queries` limit |

### Verification matrix

| Test category | Current evidence | Verdict |
| :-- | :-- | :-- |
| Regression suite | Reported passing | Rerun on final commit |
| Money-path concurrency | Regression tests cover overspending and duplicate charging | Covered locally |
| Webhook correctness | Fake-provider signature and event scenarios | Not real-provider verified |
| Workspace invitation | Browser test 6/6 | Covered reported journey |
| Domain ownership UI | Typechecked/linted, not browser-tested | Gap |
| Rollback and repair failure injection | Selected cases tested | Broader provider testing required |
| ORION automation | Backend tests and typecheck/lint evidence | Full browser flow missing |
| ORION pipelines | Broker-dependent tests fail to run | Blocked |
| Multi-worker PostgreSQL | Not tested | Gap |
| Production-provider deployment | Not tested | Gap |

---

## 4. Performance and scalability

p95 latency reaches 2.4 s at concurrency 50 on a single-process SQLite laptop setup. These are development baselines, not production SLOs.

### Reported baseline (Round 2)

| Metric | Concurrency 10 | Concurrency 50 |
| :-- | :-- | :-- |
| p50 latency | 33–128 ms | 140–700 ms |
| p95 latency | 66–285 ms | 0.6–2.4 s |
| Throughput | 76–230 requests/s | 60–230 requests/s |
| HTTP 5xx errors | 0 | 0 |

- Public price book and template catalog return HTTP 429 after about 110 requests/minute/IP, which may affect office users behind a shared IP.
- ORION lakehouse at 100k rows: validation 1.0 s, write 0.5 s, deduplication 0.17 s, aggregation 0.06 s, query 10 ms.
- Data Belt warehouse publication of 10k rows improved from 82 s to 0.15 s after bulk insertion.

### Required performance test setup
1. **Load generator:** realistic users, bursts, retries and concurrent workflows.
2. **Load-balanced API, multiple workers:** authentication, billing, Build/Bolt, WebSockets, ORION.
3. **PostgreSQL and durable queue:** lock contention, connection pool, queue depth, retries and recovery.
4. **Metrics and benchmark report:** p50/p95/p99, throughput, error rate, CPU/memory, database waits, queue age.

**Performance exit gate:** set expected traffic and measurable targets first. Re-run benchmarks on PostgreSQL with multiple workers, record environment and commit SHA, and address the 2.4 s p95 at concurrency 50.

---

## 5. Background-job and recovery architecture

Bolt workflows, Maintenance repairs and scheduler work still run on in-process threads, so a server restart can lose work in flight. Both rounds flag this as a major reliability gap.

### Target design
1. **API / agent command:** validate request, tenant, permissions and idempotency.
2. **Transactional state + outbox:** persist the business change and job intent atomically.
3. **Durable queue:** retries, backoff, visibility timeout, dead-letter handling.
4. **Workers**
   - Bolt worker: implementation, tests, quality gates and authorized deployment orchestration.
   - Miso worker: monitoring, diagnosis, incident reports and handoff to Bolt.
5. **Persistent job state and audit:** Queued → Running → Succeeded / Failed / Retry / Cancelled.

### Reliability requirements

| Requirement | Expected behavior |
| :-- | :-- |
| Durable execution | Restart does not silently discard critical jobs |
| Idempotent workers | Re-delivery does not repeat unsafe side effects |
| Retry policy | Bounded retries with backoff and clear terminal failure |
| Stale-job recovery | Detect and safely recover abandoned jobs |
| Permission recheck | Validate tenant and agent authority at execution time |
| Observability | Expose job ID, progress, attempts, error and final outcome |
| Recovery verification | Failed deployments and repairs are not reported as successful |
| Cancellation | Safe cancellation with an explicit state transition |

Select the queue technology only after auditing the existing stack; do not add a new dependency without verifying its operational requirements.

---

## 6. End-to-end business workflows

None of the four core user journeys is verified end to end against real providers. Each connects individual test suites into one journey.

### Workflow A: build to production recovery
1. User submits a build request.
2. Bolt coordinates implementation and tests.
3. Deployment is requested and authorized.
4. A build, DNS, SSL or deployment failure is injected.
5. Miso detects the incident, diagnoses it and hands off to Bolt.
6. Bolt fixes and validates the issue; authorized deployment proceeds.
7. Miso verifies recovery; audit and job state reflect the actual outcome.

**Status:** full real-provider loop not yet verified.

### Workflow B: purchase to entitlement
1. User chooses a plan, add-on or credit top-up.
2. Backend creates an idempotent pending order.
3. Provider processes the sandbox payment.
4. Signed webhook and browser confirmation may arrive in either order.
5. One conditional fulfilment operation grants the entitlement.
6. Refunds, renewals and reconciliation keep financial records consistent.

**Status:** local fake-provider coverage reported; provider test-mode payments, refunds and renewals outstanding (Razorpay, see the note at the top).

### Workflow C: invitation and workspace access
1. Admin creates an invitation with a specific role.
2. Pending invite reveals no private project metadata.
3. Invitee proves control of the invited email.
4. Backend binds the accepted seat to the correct account.
5. Roles, member removal and ownership changes are tested for authorization.

**Status:** invitation browser journey 6/6 passing (Round 2); broader workspace and ownership scenarios outstanding.

### Workflow D: ORION data to automation
1. Connect a permitted business-data source.
2. Data Belt ingests and validates records.
3. Warehouse/lakehouse operations transform and expose governed data.
4. Nova AI or other configured intelligence components produce results.
5. User approval and plan entitlements govern automation execution.
6. Outcomes are logged and reconciled with source data.

**Status:** selected Data Belt slices verified; complete ORION pipelines and Nova AI unverified.

---

## 7. Next-round implementation roadmap

Nine phases take the product from baseline audit to release candidate; production deployment stays blocked until the release gates pass.

| Phase | Workstream | Deliverables | Exit gate |
| :-- | :-- | :-- | :-- |
| 0 | Source and baseline audit | Working-tree inventory, branch/commit record, suite results | All existing changes preserved and located |
| 1 | Durable background jobs | Queue, worker lifecycle, retry/recovery design | Restart and duplicate-delivery tests pass |
| 2 | PostgreSQL concurrency | Multi-worker billing, job, rollback and domain tests | No integrity violations under races |
| 3 | Deployment and domain testing | Staging builds, DNS, SSL, failure injection and rollback | Real staging journey passes |
| 4 | Payment sandbox | Provider checkout (Razorpay), refunds, renewals and reconciliation | Provider-backed money-path tests pass |
| 5 | ORION | CRM, Data Belt, automation and Nova AI investigation/tests | Critical supported workflows verified |
| 6 | Workspace and identity | Invitations, role changes, account binding, ownership transfer | Authorization matrix passes |
| 7 | Performance and security | Load baselines, rate limits, multi-worker tests, security regression | Targets met; no critical unresolved issues |
| 8 | Release candidate | Complete regression, operational runbook and sign-off | All release gates reviewed |

Execution order may change to fit credentials and dependencies.

---

## 8. Security and financial invariants

These rules must hold under concurrency, retries, restarts and malicious requests.

| Domain | Non-negotiable invariant |
| :-- | :-- |
| Credits | Concurrent usage cannot overdraft the balance |
| Usage billing | One task's usage is charged at most once |
| Payments | One payment cannot grant duplicate credits or entitlements |
| Webhooks | Invalid signatures cannot fulfil orders |
| Refunds | Refund state and entitlement/ledger adjustments reconcile correctly |
| Invitations | Unverified invitees cannot access project information or privileged seats |
| Identity | Account linking cannot silently preserve an attacker's password |
| Domains | Ownership changes require proof of DNS control |
| Rollbacks | A stale rollback cannot undo a newer live release |
| Agent execution | Miso cannot deploy, roll back or directly repair production |
| Automation | Plan restrictions are enforced at execution time, not only in the UI |
| Jobs | Restart and retry cannot silently lose work or repeat unsafe side effects |
| Tenant security | IDs, URLs, jobs and WebSockets cannot bypass tenant authorization |

---

## 9. Release gates

No gate has passed: 3 are partial, 5 blocked and 1 unverified.

| Gate | Area | Status | Evidence / remaining work |
| :-- | :-- | :-- | :-- |
| G1 | Regression | Partial | Reported suites pass; rerun against the exact release commit |
| G2 | Money safety | Partial | Local webhook and concurrency coverage exists; sandbox refunds and renewals remain |
| G3 | Identity and security | Partial | Tenant and invitation protections tested; broader workspace/domain journeys remain |
| G4 | Deployment and domains | Blocked | Real provider deployment, DNS, SSL and rollback not verified |
| G5 | ORION | Blocked | Broker-dependent pipeline tests and full Nova AI/business journeys remain |
| G6 | Durable execution | Blocked | Critical in-process threads must be made durable or proven recoverable |
| G7 | Performance | Blocked | Single-process SQLite baseline only; multi-worker PostgreSQL testing required |
| G8 | Operations | Unverified | Backup/restore, alerting, incident runbooks and rollback evidence required |
| G9 | Final sign-off | Blocked | Release owner reviews evidence and explicitly accepts residual risks |

---

## 10. Required engineering evidence package

| Artifact | Contents |
| :-- | :-- |
| `QA_RELEASE_MATRIX.md` | Feature coverage, test references, outcomes and gaps |
| `DEFECT_REGISTER.md` | All 27 reported defect IDs, severity, fixes and regression evidence |
| `PAYMENT_SANDBOX_REPORT.md` | Checkout, webhook, refund, renewal and reconciliation results |
| `DEPLOYMENT_FAILURE_TESTS.md` | Build, DNS, SSL, rollback and provider failure results |
| `ORION_E2E_REPORT.md` | CRM, Data Belt, automation, Nova AI and pipeline evidence |
| `BACKGROUND_JOBS_DESIGN.md` | Queue architecture, retry policy, idempotency and recovery |
| `PERFORMANCE_BASELINE.md` | Reproducible benchmark environment, workload and measurements |
| `RELEASE_RUNBOOK.md` | Deployment, monitoring, rollback, incident response and recovery |
| `RELEASE_SIGNOFF.md` | Gate decisions, accepted risks, owners and final approval |

---

## 11. Final engineering verdict: release blocked

Two QA rounds are complete, but substantial release verification remains. The next release candidate must include:

- [ ] Both rounds' fixes in the intended release branch
- [ ] Durable background processing and restart-recovery tests
- [ ] Real staging deployment, DNS, SSL and rollback verification
- [ ] Provider test-mode tests (Razorpay), including refunds and renewals
- [ ] ORION integration coverage and broker-dependent test execution
- [ ] Multi-worker PostgreSQL performance results
- [ ] Passing regression suites and reviewed release evidence

**Execution rule:** preserve the uncommitted changes, verify the actual source repository, implement and test the next round, and report precisely what passed and what remains blocked. Do not push, deploy or declare the product production-ready until the relevant gates are verified and authorized.
