# Maintenance IO — monitoring, diagnosis and safe repairs

Maintenance IO is the layer after Deployer IO:

**Build → Deploy → Monitor → Diagnose → Fix → Verify → Repeat.**

- **UI:** `UI-Server/app/maintenance` (Maintenance.io, "Maintain" in the top navigation).
- **API:** `API-Server/app/maintenance` (`/api/v1/app/maintenance`).
- **Data:** `maint_*` tables. **Settings:** `MAINT_*`.

## Flow

```
Maintenance.io UI ── lib/maintenance.js ──▶ Control plane (FastAPI)
  projects · components · incidents · Fix Center      auth + roles (service.access) · validation · rate limits
                                                      │
                     Scheduler (durable leases) ◀─────┤  component registry (config schemas)
                     └─ checks (netguard: public      │
                        targets only, size/time caps)  │  ingest ◀── browser snippet / store order events
                                                      ▼
                     Incident engine: thresholds → dedupe → correlate with Deployer.io releases
                        → severity → lifecycle (open … verifying → resolved / reopened)
                                                      ▼
                     Diagnosis: facts (observed) + rule hypotheses (+ optional AI hypothesis)
                                                      ▼
                     Fix Center & policy gate: explain · propose · approve (admin) · execute
                                                      ▼
                     Repair orchestrator: allow-listed actions → verification checks → succeeded / failed + escalate
                                                      ▼
                     Notifications (in-app, email, Slack, Teams, signed webhooks) · reports · activity log · audit trail
```

Website analysis comes first for a new project: **analyse → blueprint → recommended components → configure → monitor**. The blueprint marks every fact as *confirmed* (observed on the site), *inferred* (a judgement from signals, with its confidence) or *unknown* (needs a connection we don't have). Recommendations are only added when the user chooses them. After every production release from Deployer.io the site is re-analysed automatically (at most every 6 hours; `MAINT_AUTO_ANALYZE`).

| Module | Responsibility |
|---|---|
| `service.py` | Projects, members and roles (viewer < developer < admin < owner), ownership verification, components, activity |
| `components.py` | Component registry, config schemas and the checks (uptime, API, SSL, security headers, performance, store inventory) |
| `netguard.py` | Safe outbound HTTP: public addresses only, redirects re-checked, byte and time caps, classified errors |
| `scheduler.py` | Durable scheduling with leases, retry, backoff and dead-lettering, retention, the worker loop (`python -m app.maintenance.worker`) |
| `incidents.py` | Incident engine: thresholds, deduplication, correlation with releases, severity, lifecycle, recovery and reopening |
| `diagnosis.py` | Rule-based facts and hypotheses; cross-signal correlation (other incidents in the same 30-minute window, failing components, API-provider errors → a shared-root-cause hypothesis); optional AI hypothesis (OpenRouter), with evidence passed as untrusted data |
| `repair.py` | Fix Center: proposals, approvals, allow-listed actions (rollback, recheck, snooze, manual), verification |
| `notify.py` | Channels, alert text, deduplication, quiet hours, escalation reminders, delivery records |
| `telemetry.py` | Browser snippet and event ingestion (frontend errors, Web Vitals, order and payment events) |
| `integration.py` | Deployer.io: a production release auto-registers and re-verifies the app; connect existing deployments |
| `overview.py` | Dashboard numbers computed only from stored checks and incidents |
| `extra_components.py` | Job heartbeats, content change, DNS records, TCP ports, domain expiry (RDAP) |
| `crew_tools.py`, `tasks.py`, `miso.py`, `bolt.py` | Bolt & Miso: the role-scoped tool gate, the shared task record and state machine, Miso's handoff and health gate, Bolt's review → approach → preview → quality gate → approval → publish |
| `ops_components.py` | Database health and server metrics (your app or a cron line pushes JSON to a write-only report URL, or we pull your JSON health endpoint; a report that stops arriving alerts), dependency vulnerabilities from OSV.dev (lockfile / manifest URL or a package list) |
| `usage.py` | API usage & cost: usage-event ingest (`POST /usage/{ingest_key}`, minute buckets), per provider / model / agent / environment, p50/p95/p99, reported vs estimated cost (price table), budgets, forecast, spike / 429 / error / runaway-agent alerts, OpenRouter confirmed quota, OpenAI (Costs API) and Anthropic (Admin API cost report) billed spend with admin keys, cached for an hour |
| `analysis.py` | Website analysis → maintenance blueprint (technologies, store / app signals, pages checked) and recommended components |
| `insights.py` | Dashboard widgets (views only — a widget never installs a component), hosting: Deployer.io usage with estimates from your unit prices, our own measured uptime / latency for any host, and a ledger of hosting bills you record (billed, kept apart from estimates), daily / weekly reports and the weekly digest, integrations status |

**Labelling rules:** costs are *reported* (sent by your service, or a bill you entered), *estimated* (tokens × your price table, or hosting usage × your unit prices) or *confirmed by provider* (OpenRouter key, OpenAI / Anthropic billing APIs). User budgets are shown as budgets, never as provider quotas. A missing number is shown as "—".

## Bolt & Miso

Two agents, with the boundary enforced in code (`crew_tools.py`), not in a prompt:

| | Miso — Maintenance Specialist | Bolt — Lead Developer |
|---|---|---|
| Does | Monitors, diagnoses, explains impact and likely cause, recommends, hands findings to Bolt, checks the live app recovered | Reviews Miso's evidence independently, explains the approach, implements, runs the quality gate, retries, reports |
| Tools | read-only: incidents, checks, probes, re-running monitoring checks, deployment status | + release files, preview deploys, production deploys and rollbacks (production only with an admin's approval) |
| Never | writes code, deploys, rolls back, changes production or data | publishes a change that failed its checks, or without approval |

```
Incident ─ Miso: build_handoff (facts · likely causes · unknowns · evidence refs · suggested tests · success criteria)
   → task NEW → Bolt ANALYZING: is it code? can I reach the source? does it reproduce? (else BLOCKED, with why)
   → APPROACH_PROPOSED ─(developer approves)→ IMPLEMENTING: candidate change → Deployer.io PREVIEW
   → VALIDATING: quality gate — change scope · static analysis · security · preview build · requirements
                 (Miso's tests on the preview) · regression (existing pages) · runtime
        fail → RETRYING with the failing checks fed back (revised approach) … MAINT_BOLT_MAX_RETRIES → BLOCKED
        pass → AWAITING_APPROVAL ─(admin publishes)→ production → COMPLETE ─(declined)→ PARTIALLY_COMPLETE
   → Miso's health gate (separate): re-runs the monitoring checks → recovered / still failing → follow-up task
```

- **Scope:** Bolt changes apps deployed with Deployer.io as static sites (he works from the live release's files). Build-step apps and external sites are BLOCKED with the reason (he'd need the source repository).
- **Model:** code is written by the configured model (`OPENROUTER_API_KEY`, `ARIX_MODEL`); without one, tasks are BLOCKED and say so.
- **State:** `maint_tasks` (status, owner, handoff, review, approach, attempts with their checks, approvals, both gates, final report, audited transitions, lease) and `maint_task_messages` (one thread; each message once per task, so repeated events never notify twice).
- **Checks are never faked:** a check that couldn't run is "not run", and the gate only passes when every check passed.

## Running it

Maintenance IO runs inside the API server by default (`MAINT_WORKER=inline`). For a separate worker:

```
MAINT_WORKER=external
python -m app.maintenance.worker --concurrency 4
```

Settings (`.env`):
- **Required for email alerts:** `SMTP_*`.
- **Optional:** AI diagnosis uses `OPENROUTER_API_KEY` and `ARIX_MODEL`.
- **Development only:** `MAINT_ALLOW_PRIVATE_TARGETS=true` lets checks reach private addresses such as localhost.
- **Other settings:**
  - `MAINT_AUTO_REGISTER` (default `true`): Deployer.io production releases are monitored automatically.
  - `MAINT_RETENTION_DAYS` (default `30`): how long check results are kept.
  - `MAINT_BOLT_MAX_RETRIES` (default `2`): Bolt's revised attempts after a failed quality gate before the task is BLOCKED.
  - `MAINT_HEALTH_GATE_MIN` (default `15`): how long Miso watches the live app after a fix before calling it still failing.
  - `MAINT_AUTO_ANALYZE` (default `true`): re-analyse the website after Deployer.io production releases (`false` to turn off).

## Audit

What exists and works, what's partial, and what isn't available on this server.

**Project service, onboarding and roles**
- ✅ Projects for Deployer.io apps (auto-registered, or "connect deployed") and for external websites.
- ✅ Ownership verification by file, meta tag or DNS TXT record.
- ✅ Four roles, enforced by the server; non-members get 404.
- ✅ Onboarding checklist.

**Component registry:** ✅ configuration schemas, enable/disable, intervals, and status values: pending, passing, failing, error (dead-lettered) and paused.

**Website uptime:** ✅ HTTP/HTTPS status, DNS, TLS, timeouts, connection errors, blank-page text check, several pages, a quick retry on failure, and recovery verification. ⛔ Checks from several regions (single location).

**Frontend:** ✅ browser snippet reporting JS errors, failed requests, missing assets, LCP/CLS/TTFB and release tags, grouped by fingerprint.

**Backend and API:** ✅ status, latency, timeouts, credentials (stored encrypted), required JSON fields, and 4xx/5xx classification. 🟡 Logs and tracing integrations: not yet.

**Database:** ⛔ needs an agent or provider integration. Shown as unavailable, with the reason.

**Deployments:** ✅ failed releases, regressions after a release, and rollback through Deployer.io (approval-gated, verified).

**Performance and infrastructure:** ✅ thresholds, a 24-hour baseline anomaly check and page weight. ⛔ CPU, memory and queues (needs OpenTelemetry or a provider integration).

**Security:** ✅ TLS expiry and trust; passive security-header and cookie checks. ⛔ Dependency and secret scanning (needs a scanner integration). There's no intrusive scanning.

**E-commerce:**
- ✅ Low, out-of-stock and critical products (per-product thresholds) and missing prices, from Shopify, WooCommerce or a custom JSON API. Read-only.
- ✅ Checkout and payment failure rates from order events.
- 🟡 Revenue and order-volume anomalies: not yet.

**Incidents and diagnosis**
- ✅ Thresholds, deduplication, correlation with releases, timeline, severity, reopening.
- ✅ Facts kept separate from hypotheses; AI on request, labelled as a hypothesis.

**Fix Center**
- ✅ Mode 1: explain, then mark done and verify.
- ✅ Mode 2: proposals with full plans.
- ✅ Mode 3: approve and execute (rollback).
- ✅ Mode 4: policy automation (low-risk recheck only).
- ⛔ Generated code changes or scripts: not executed (no isolated sandbox on this server).

**Notifications:** ✅ in-app, email (SMTP), Slack, signed webhooks, minimum severity per channel, quiet hours, escalation reminders, deduplication and delivery status. 🟡 Microsoft Teams: use a webhook channel.

**Scale and reliability:** ✅ durable leased scheduling, idempotent incident updates, backoff, dead-lettering, rate limits, per-project quotas (25 components, 50 members) and retention. 🟡 Self-monitoring of queue depth and worker health: not yet.

## Definition of Done

Covered by `tests/test_maintenance.py::TestDefinitionOfDone` (offline) and by an end-to-end run with the real UI client against a real server and scheduler:

1. **Create and connect:** a Deployer.io production release registers the project; external sites are created and verified.
2. **Add and configure:** components are added and configured, e.g. uptime on `/` and `/about.html`.
3. **Real check:** a real check runs, is stored, and the project shows "healthy".
4. **Detect failure:** a release that removes a page triggers a 404 after 2 checks (the threshold).
5. **Evidence:** an incident is created with evidence, the correlated release and a timeline.
6. **Notify:** admins are notified in-app and by email. When SMTP isn't configured, the email delivery is recorded as skipped, with the reason.
7. **Diagnose:** facts, hypotheses and next steps; the AI hypothesis came from a real model call in the end-to-end run.
8. **Propose:** a rollback is proposed, with risk, side effects, undo and verification.
9. **Approval:** a developer gets 403; executing without approval gets 409; a non-member gets 404.
10. **Execute:** an admin approves and the rollback runs (via Site Host, which re-verifies the release first).
11. **Verify:** real checks pass, the repair is marked succeeded and the incident resolved. If verification fails, the repair is marked failed (tested).
12. **History:** the full history is in the activity log, the incident timeline and the audit trail.

**E-commerce:** a test low-stock condition (4 units against a threshold of 10) raises a critical incident and a notification. Only GET requests reach the store; no inventory-changing repair exists.

## Tests

`pytest tests/test_maintenance.py`: 54 tests, offline (the AI model is replaced by a scripted stand-in; deployments, probes, gates and approvals run for real).
