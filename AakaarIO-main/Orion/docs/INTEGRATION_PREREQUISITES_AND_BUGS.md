# AakaarIO ⇄ Orion — Integration Prerequisites, Bugs & Fixes

**Part 1** — every reported issue and its fix (pages 1–4) · **Part 2** — architecture & 1M-user scale review

> **One document for everything that was reported.** It merges the security & code review of 05/10, the dependency review of 09/10 and the integration prerequisites, and shows how each item was fixed and proven. **Status: 19/19 reported items fixed and verified live** (12 Oct 2026) against the running stack at `http://localhost:8080`.

## 1. How to run it

```bash
cd Orion/infra/aakaario-platform
./setup.sh you@example.com   # first time: secrets, SSO keys, migrations, Orion wiring
docker compose up -d          # every time after; docker compose down to stop
```

| Address | What |
|---|---|
| http://localhost:8080 | AakaarIO (builder) — sign up here |
| http://localhost:8080/pricing | ORION plans (Basic ₹8,000 · Pro ₹20,000), 14-day trial |
| http://localhost:8080/crm | The CRM (ORION plans), single sign-on with the AakaarIO account |

## 2. Every reported item, fixed and verified

### Security review (05/10)

| Status | Issue | Fix and evidence |
|---|---|---|
| ✅ Fixed | S1 · editor message listeners accept any sender | components/common/FileExplorer.jsx accepts a message only when event.source is its own sandboxed iframe; filename sanitised, size capped |
| ✅ Fixed | S2 · /agents/blueprint, /pipeline, /tasks need no login | live: unauthenticated → 401/401/401; tasks are owner-only (404 for others) |
| ✅ Fixed | S3 · OTP random.randint, email enumeration, SMTP errors returned | secrets.randbelow; code stored as SHA-256; 5-guess burn; live: known and unknown email get identical 200 responses; SMTP errors only logged |

### Code review bugs

| Status | Issue | Fix and evidence |
|---|---|---|
| ✅ Fixed | #1 High · formatText not imported (Ctrl+S fails with Format on save) | app/code/page.js imports formatText |
| ✅ Fixed | #2 Medium · lineRange wrong at offset 0 | lineStart() guard; regression test passes (8 IDE tests, 0 failing) |
| ✅ Fixed | #3 Medium · expand() drops unmatched groups ($N shifts) | `(a)?(b)` with `[$1\|$2]` on `b` now gives `[\|b]` (regression test) |
| ✅ Fixed | #4 Medium · Replace All skips files past the 800-match cap | Replace All walks every file the filter selects, not the capped result list; toast reports real counts |
| ✅ Fixed | #5 Low · globToRe unanchored (*.ts matches page.tsx) | anchored ^…$; name-vs-path matching (test) |
| ✅ Fixed | #6 Low · session resume opens a stale/deleted tab | first tab chosen from the saved session's files |
| ✅ Fixed | #7 Low · pending canvas autosave overwrites stage 'code' | continueToCode marks the design saved, so the pending autosave is a no-op |

### Dependency review (09/10)

| Status | Issue | Fix and evidence |
|---|---|---|
| ✅ Fixed | MinIO image unpinned (chainguard/minio:latest) | both MinIO services pinned by digest |

### Integration prerequisites

| Status | Issue | Fix and evidence |
|---|---|---|
| ✅ Fixed | 1 · agent endpoints unauthenticated, everyone recorded as 'api-user' | live: 401 without login; a pipeline job started by the check user is stored under its own uid (3c528abf…) |
| ✅ Fixed | 2 · SQLite with no migrations (no outbox, no replica) | live: AakaarIO on PostgreSQL at Alembic revision 0004; SQLite refused in staging/production |
| ✅ Fixed | 3 · audit sequence counter in memory, resets on restart | trails ordered/checkpointed by the DB id |
| ✅ Fixed | 4 · LLM cost tracking memory-only | every call writes llm.usage to the outbox, attributed to the paying user |
| ✅ Fixed | 5 · blueprint files on local disk, unreachable by Orion | artifact store: S3 (ARTIFACTS_BUCKET) / MinIO; events carry key + SHA-256 |
| ✅ Fixed | 6 · Celery broker hard-coded to localhost:6379 (shared with Orion) | CELERY_BROKER_URL from env; AakaarIO uses Redis DB 2/3, Orion DB 0 |
| ✅ Fixed | 7 · credits never deducted | atomic conditional debit + ledger + automatic refund on failure; live: the check user's AI call was charged, and — no Gemini key on this server, so it returned 503 — refunded (ledger shows both) |
| ✅ Fixed | Outbox → Orion ingestion working end to end | live: outbox sent 79/79; Orion ledger mapped 79/79 |

Evidence marked *live* was produced by probing the running stack (a fresh account signs up, calls endpoints, and the databases are inspected); the rest is checked in source and by regression tests.

## 3. Further issues found and fixed during the integration

### AakaarIO

| Issue | Fix |
|---|---|
| JWT signing key fell back to the literal text "None" when SECRET_KEY was unset — anyone could forge a login | Refused in staging/production; random ephemeral key locally |
| Login always failed (422): form required `remember_me`, UI never sent it; UI posted to `undefinedundefined` without `.env.local` | Field optional; UI uses endpoint defaults |
| Unknown email 404 vs wrong password 401 (account enumeration); no lockout | Identical 401s, lockout after 10 failures |
| 2FA never enforced at login | Enforced once enrolled; disabling needs a code |
| No password reset/change backend; reset UI would have allowed takeover by user id | Email-code reset and authenticated change; both revoke all sessions |
| Canvas rooms readable/writable by anyone knowing a project id | Login required, owner + share token, size limits |
| All LLM generation routes open to anyone (spending quota) | Login, per-user rate limit, credits |
| Driver/exception text returned to clients; CORS/hosts hard-coded with stale ngrok | Generic errors; env-driven CORS/hosts; CSP on the API |
| Celery dispatch path imported a worker module that did not exist | Real worker + async job model (202 + polling) |

### Orion

| Issue | Fix |
|---|---|
| `/auth/register` let anyone with a workspace id join that tenant | Disabled outside local/test; SSO or admin only |
| MCP `credentialEnv` could send any server secret (JWT key, AWS keys) to a URL chosen by the caller | Only `MCP_CRED_*`; DNS re-checked on connect; no redirects |
| Automation API routes unauthenticated; one JSON file on disk for all tenants | Caller's token forwarded; per-workspace versioned store in Postgres |
| Dev JWT/vault/S3/DB secrets accepted in production | Startup refuses them |
| Refresh tokens not rotated or revocable | Single-use rotation, reuse revokes all, token version on every request |
| Per-process rate limits; no login throttling | Redis-backed limits and lockout |
| Webhooks replayable, secret in clear on the broker, SSRF to internal hosts, secret never shown | Timestamped signatures, vault-encrypted, URL guard, secret shown once |
| CRM screens showed hard-coded sample data, not the database | Dashboard, leads, deals, tasks, contacts, companies use the CRM API |
| CRM API image could not start (missing package); `/metrics` public with unbounded labels | Image fixed; route-template labels; blocked at the edge |

## 4. Architecture followed (scalable design)

| Design rule (integration plan) | Where it is implemented |
|---|---|
| No dual writes: event + change in one transaction | `integration_outbox` written in the caller's transaction (`app/services/outbox.py`) |
| Relay: batches ≤ 500 / 1 MB, idempotency key, backoff with jitter, N relays in parallel | `app/workers/outbox_relay.py` (`FOR UPDATE SKIP LOCKED`) |
| Constant-work ingest edge: auth → validate → dedupe → enqueue → 202 | `apps/databelt_api/routers/ingest_events.py` (ON CONFLICT dedupe ledger) |
| CRM upserts on external refs, replay-safe; analytics off the CRM database | `apps/crm_api/services/aakaario_mapping.py`; raw events to lakehouse Bronze |
| Separate queues so slow work never blocks CRM updates | `ingest.crm`, `webhooks`, `aakaario.pipeline`, `aakaario.deploy`, `aakaario.ops` |
| Long work never inside an HTTP request | Pipeline and deploy return 202 + job; workers use a 50-thread pool |
| Postgres + migrations, PgBouncer-friendly pools, Redis for shared state | Alembic on both services; bounded pools; Redis rate limits and canvas fan-out |
| Signals back to the Maintenance Agent | Signed, replay-protected webhooks → `app/agents/maintenance/signals.py` |
| Single sign-on, Orion never holds AakaarIO login power | Ed25519 one-time hand-off; Orion has only the public key |

**1M-user verdict:** the platform (sign-in, builder, CRM, integration) holds at 1M users on the documented deployment shape — the event rate (~1,500/s peak) sits inside tier T2. The binding limits are AI-provider quota and the cost/routing of hosting deployed apps (ALB host rules reach ~5,000 apps; a shared router fleet is the documented next step).

## 5. Tests

| Suite | Result |
|---|---|
| AakaarIO API (pytest) | 71 passed |
| AakaarIO legacy test scripts | 6/6, 0 failures |
| AakaarIO IDE regression tests (bugs #2, #3, #5) | 8/8 |
| Orion (unit + integration on Postgres) | 490 passed |
| Live verification of reported items | 19/19 |

Full architecture, capacity numbers and remaining open items follow in Part 2.

<div style="break-before: page"></div>

# Part 2 — Architecture & scale review


> **Status:** implemented (October 2026). This replaces the v1.0 *proposal* of
> 2026-10-09; every prerequisite and ingestion point it listed is now built,
> tested, and mapped to code below. Remaining gaps are listed honestly in §9.
>
> **Product decisions** (2026-10-11, updated 2026-10-12): the CRM is sold as
> **ORION Basic** (₹8,000/mo · $99) and **ORION Pro** (₹20,000/mo · $259) via
> Razorpay, with a 14-day no-card trial (§2.5); the Deploy Agent ships apps to **AWS**; Orion stays a separate app
> served on the **same domain** (`/crm`), reskinned as part of AakaarIO, with
> the user's AakaarIO email (single sign-on, no second password).

---

### 1. The product in one picture

AakaarIO turns a plain-English idea into a live app through a pipeline of AI
agents. Orion is **Agent 6 (Maintenance)**: the CRM and data platform that
knows every customer and every deployed app after launch.

| # | Agent | What it produces | Where (AakaarIO `API-Server/`) |
|---|---|---|---|
| 0 | Discovery | Project brief (Q&A) | `app/api/blueprint.py` (`/followups`) |
| 1 | Blueprint | `blueprint.json` (schema, API, auth) | `app/agents/blueprint/` |
| 2 | Frontend | UI code | `app/core/frontend_gen/` |
| 3 | Backend | API code (Express + Prisma) | `app/core/backend_gen/` |
| 4 | Connect | One deployable bundle: FE ↔ BE wiring, Dockerfile, start script | `app/agents/deploy/bundle.py` |
| 5 | **Deploy** | Live app on AWS, HTTPS, health-checked | `app/agents/deploy/{engine,aws}.py` |
| 6 | **Maintenance** | App health, customer CRM, signals | `app/agents/maintenance/` + **Orion** |
| — | Boss | Orchestration, review, retry, escalation, audit | `app/agents/boss/` |

> Code IDs differ from product numbering for historical reasons: in
> `AgentId`, Blueprint=1, Backend=2, Frontend=3, Deploy=4. The `/agents/status`
> endpoint and integration events use the product numbering above.

```mermaid
flowchart LR
    subgraph EDGE[One domain · Caddy gateway / ALB]
      G((HTTPS))
    end
    subgraph AK[AakaarIO]
      UI[Web app /]
      API[API /api/v1/app]
      W[Workers: pipeline · deploy]
      OPS[Ops worker: outbox relay · app health]
      PG1[(Postgres: users, jobs,\noutbox, deployments)]
      S3A[(S3 artifacts)]
    end
    subgraph OR[Orion — Agent 6]
      WEB[CRM web /crm]
      CRM[CRM API /orion/crm]
      BELT[Data Belt API /orion/data\nPOST /api/v1/ingest/events]
      MAP[CRM mapping worker]
      PG2[(Postgres: CRM, ledger)]
      LH[(Lakehouse Bronze)]
    end
    subgraph AWS[Apps built by Agent 5]
      CB[CodeBuild → ECR]
      ALB[ALB *.apps domain]
      ECS[Fargate tasks]
      AUR[(Aurora: per-app DB)]
    end
    G --> UI & API & WEB & CRM & BELT
    API --> PG1 --> OPS -->|batched events, API key| BELT --> MAP --> PG2
    MAP --> LH
    MAP -->|signed webhooks| API
    API -->|SSO hand-off, Ed25519| WEB
    W --> CB --> ECS --> AUR
    ALB --> ECS
    OPS -->|health probes| ALB
```

---

### 2. How the two systems connect

#### 2.1 Identity — one account, one email (SSO)

1. A signed-in ORION (trial, Basic or Pro) user opens **CRM & Maintenance** (`/workspace/crm`).
2. AakaarIO signs a **60-second, single-use Ed25519 JWT** (`aud=orion`,
   `iss=aakaario`, `jti`) — `app/core/sso.py`, `app/api/orion.py`.
3. The browser lands on `/crm/sso#token=…`. The token travels in the URL
   **fragment**, which browsers never send to servers, and is wiped from
   history immediately (`apps/web/app/(auth)/sso/page.tsx`).
4. Orion verifies it with the **public key only**, rejects replays (Redis
   `SET NX` on `jti`), rejects accounts without an ORION plan (402), and provisions —
   idempotently and race-safely — that customer's own workspace
   (`external_ref = aakaario:user:<uid>`), an admin role and a default pipeline
   (`shared/auth_rbac/aakaario_sso.py`).
5. Orion issues its own short-lived access token + rotating refresh token.

Orion never holds a key that can mint AakaarIO logins. SSO-only accounts have
no usable password.

#### 2.2 Facts flow AakaarIO → Orion (transactional outbox)

* Every domain change and its integration event commit **in one transaction**
  (`app/services/outbox.py` → `integration_outbox`). No dual writes.
* The relay (`app/workers/outbox_relay.py`) sends unsent rows in id order with
  `FOR UPDATE SKIP LOCKED` (N relays in parallel, no double-send), batches of
  ≤ 500 events / 1 MB, a deterministic `Idempotency-Key`, LLM-usage roll-up per
  user-minute, and exponential backoff with full jitter. An Orion outage only
  grows the outbox.
* Orion's ingest edge (`apps/databelt_api/routers/ingest_events.py`) does
  constant work: API-key auth (WRITE scope, Redis rate limit) → per-event
  validation (known types, secret-field denylist) → `INSERT … ON CONFLICT DO
  NOTHING` into the dedupe ledger → enqueue → **202**. A bad event is rejected
  alone; it never fails the batch.
* The CRM mapping worker (`workers/crm_mapping_worker/tasks.py` →
  `apps/crm_api/services/aakaario_mapping.py`) upserts on external refs, so
  replays are harmless, appends raw events to Bronze, and fires signals.

#### 2.3 Decisions flow Orion → Maintenance Agent (signed webhooks)

Orion signs `"<timestamp>.<body>"` with HMAC-SHA256 (`X-Orion-Signature`,
`X-Orion-Timestamp`, `X-Orion-Delivery`); AakaarIO rejects stale (> 5 min) or
replayed deliveries (`app/api/orion.py`) and acts in
`app/agents/maintenance/signals.py`:

| Orion signal | Trigger | Maintenance Agent action |
|---|---|---|
| `customer.health_dropped` | health score crosses below 40 | immediate re-check of the customer's apps; outreach task |
| `customer.escalation_streak` | ≥ 2 escalations in 7 days | premium model tier + human review (recorded action) |
| `deal.won` / `lead.converted` | sales closes the customer | upgrade to ORION Pro, grant 1,000 credits |

#### 2.4 Plans, billing and access (ORION)

| | ORION Basic | ORION Pro |
|---|---|---|
| Price (ex-GST; +18% on INR) | ₹8,000/mo · $99 | ₹20,000/mo · $259 |
| Users | 10 incl. (+₹700, max 25) | 20 incl. (+₹900, max 60) |
| Nova AI | 500 queries/mo | 2,000 queries/mo |
| Automation | add-on | 10,000 runs/mo |
| Connectors | Git (+ add-ons) | + Google Workspace, Microsoft 365 |
| Support | email, 24h | priority chat, 4 business hours |

Annual billing is 20% off. Above 60 users / SLA / Data Belt → Aakaario Enterprise.

* **Where people find it:** "CRM" and "Pricing" in the builder's top bar and
  on the landing page; `/pricing` (plans, comparison, add-ons) and
  `/workspace/crm` (opens the CRM, or offers the trial).
* **How they pay:** `POST /billing/checkout` creates a Razorpay subscription →
  Razorpay Checkout → `POST /billing/verify` (HMAC of
  `payment_id|subscription_id`) activates at once; the signed Razorpay
  webhook (`/billing/webhook`, idempotent per event id) is the source of
  truth for renewals, cancellations and failures. Without keys, a clearly
  labelled demo checkout runs locally only (`BILLING_DEMO_MODE`, refused in
  production). Plans are created with
  `python -m app.services.billing create-razorpay-plans`.
* **What it unlocks:** AakaarIO mints the SSO token only for an active ORION
  plan; the token carries the plan, its expiry and its entitlements; Orion
  stores them on the customer's workspace and enforces them (seats, running
  workflows, expiry → 402). The catalog lives in one place:
  `API-Server/app/services/billing.py`.
* **Revenue in the CRM:** every plan change emits `subscription.changed`;
  the customer's lifecycle deal in AakaarIO's internal workspace carries their
  monthly revenue.

#### 2.5 What each CRM shows

* **AakaarIO's internal workspace** (operators): every AakaarIO customer as a
  lead + lifecycle deal, escalations, failed deploys, app-down alerts, health.
* **A customer's own workspace** (ORION plans): their own leads/deals/tasks,
  plus alerts about *their* apps (app down, deploy failed, escalation) and a
  log of live deploys, mirrored by the mapping worker.
* The CRM screens (dashboard, leads, deals, tasks, contacts, companies) read
  and write the CRM API; the Phase-1 sample data is no longer shown.

#### 2.6 Event catalogue (all live)

| Point | Event | Born in | Orion effect |
|---|---|---|---|
| IP-01 | `user.registered` | `api/user.py` signup | Lead + lifecycle Deal (*Signed up*) |
| IP-02 | `user.email_verified` | `api/user.py` verify-otp | Lead → Qualified |
| IP-03 | `user.2fa_enabled` | `api/user.py` | Bronze |
| IP-04 | `user.active` | login (≤ 1/user/day) | health +2 |
| IP-05 | `credits.changed` | `services/credits.py` | low balance → upsell Task (monthly) |
| IP-06 | `user.deleted` | `api/user.py` account delete | **erasure** of Lead/Contact/Deal/Tasks |
| IP-10 | `discovery.brief_completed` | `api/blueprint.py` | Deal → *Briefed* |
| IP-11 | `project.generation_started` | `boss/task_decomposer.py` | Deal → *Building* |
| IP-12 | `task.state_changed` | `boss/state_machine.py` (same txn) | Bronze (per-agent latency/retries) |
| IP-13 | `task.escalated` | `boss/escalation_handler.py` | Task "Generation escalated", health −15 |
| IP-14 | `audit.event` | `services/audit_service.py` (same txn) | Bronze |
| IP-20 | `blueprint.completed` | `api/blueprint.py` | Bronze |
| IP-21/22 | `frontend.generated` / `backend.generated` | `api/design.py`, `api/backend.py` | Bronze |
| IP-23 | `generation.completed` | `api/generate_full.py` | Deal → *Generated*, Lead → Contact |
| IP-31 | `deploy.succeeded` / `deploy.failed` | `agents/deploy/engine.py` | Deal → *Live* / Task "Deploy failed" |
| IP-40 | `app.health_changed` | `agents/maintenance/monitor.py` | down → urgent Task (auto-closed on recovery), health −20 |
| IP-50 | `llm.usage` | `core/llm/provider.py` (P5) | Bronze (cost per user/project) |
| IP-51 | `artifact.created` | blueprint store (key + SHA-256 only) | Bronze (embeddings later) |
| — | `subscription.changed` | `api/billing.py` | lifecycle deal value = monthly revenue |

Lifecycle stages (seeded per workspace on first use): **Signed up → Briefed →
Building → Generated → Live → Maintained**, plus **At risk** (health < 40).
Stages only move forward; "At risk" is entered and left by the health rules.

---

### 3. Agent 5 — the Deploy Agent on AWS

```
IDE "Deploy" → POST /api/v1/app/deploy (files)            ← 202, poll /deploy/{id}
  Connect (Agent 4): validate paths, strip secrets (.env, keys), add non-root
  multi-stage Dockerfile, start script (prisma migrate → API → Next), /api/*
  rewrite, buildspec, k8s manifest → deterministic zip (content-addressed)
  ↓ worker (queue aakaario.deploy)
  upload → S3      repository → ECR (immutable tags, scan on push, keep 10)
  build  → CodeBuild (isolated, never on our servers)
  configure → Secrets Manager (JWT secret, per-app DB on shared Aurora)
  task → ECS task definition (Fargate, secrets by ARN, awslogs)
  target_group → route (ALB host rule, sharded listeners) → dns (Route 53 alias)
  service → create/update with circuit-breaker rollback → stabilise → verify (HTTPS)
  ⇒ LIVE at https://<slug>.<apps domain>   (emits deploy.succeeded)
```

Every step is idempotent and recorded on the `deployments` row, so a crashed
deploy is resumed by running it again; redeploying unchanged code reuses the
image. Without AWS configuration the agent stops at a ready bundle
(`BUNDLED`) — local development never needs an account. Shared infrastructure
is `infra/terraform/modules/app_hosting` (ECS cluster, sharded ALBs + wildcard
ACM, CodeBuild, source bucket, Aurora Serverless v2, least-privilege IAM); its
`deploy_env` output is exactly the `DEPLOY_*` environment of the workers.

Tested end to end against moto (S3, ECR, ECS, ELBv2, Route 53, CodeBuild,
Secrets Manager): `API-Server/tests/pytest/test_deploy.py`.

---

### 4. Security fixes made

#### 4.1 AakaarIO

| Issue (where reported) | Fix |
|---|---|
| `SECRET_KEY = str(getenv(...))` → literal `"None"` signing key when unset: anyone could mint a token for any account | Refuses weak/missing keys in staging/production; ephemeral random key locally (`core/config.py`) |
| **Login always failed (422)**: form required `remember_me`, UI never sent it; UI posted to `undefinedundefined` without `.env.local` | Optional field; UI uses endpoint defaults (`forms/user.py`, `app/login/page.js`) |
| Unknown email → 404, wrong password → 401 (account enumeration); no lockout | Identical 401s, constant-time path, lockout after 10 failures |
| 2FA never enforced at login; `is_2FA_enabled` defaulted to True but meant nothing | Enforced when enrolled; re-enrolment blocked; disable requires a code |
| OTP: `random.randint`, stored in clear, default `'000000'`, unlimited guesses, 404 enumeration, SMTP errors returned (review S3) | `secrets`, SHA-256 at rest, 5-guess burn, purpose-bound, generic responses, background send |
| No password reset / change backend; reset UI posted user-id + new password (takeover by design if built naively) | Email-code reset; authenticated change; both revoke all sessions (`token_version`) |
| Agent / generation / blueprint endpoints unauthenticated, `user_id="api-user"` (P1, review S2) | Every LLM route requires a verified account, per-user rate limit, credits; real `uid` everywhere |
| `/agents/tasks/{id}` readable by anyone with the UUID (S2) | Owner-only (404 otherwise) |
| Canvas rooms: anyone with a project id could read/overwrite (HTTP + WebSocket) | Signed-in only (token as WS subprotocol, not in URLs), owner + share-token, size/room limits |
| `postMessage` listeners without origin/source check (S1) | Listener checks `event.source` is its own sandboxed iframe; filename/size sanitised |
| Driver/exception text returned to clients | Generic errors; details logged |
| CORS/hosts hard-coded incl. stale ngrok; unused session middleware; HSTS on HTTP | Env-driven; removed; HSTS only in production; CSP on API |
| Stray files committed (review §5) | Removed |

#### 4.2 Orion

| Issue | Fix |
|---|---|
| **`POST /auth/register` let anyone holding a workspace id join that tenant** | Disabled outside local/test (SSO or admin only) |
| **MCP `credentialEnv` could name any server variable** (`ORION_JWT_SECRET`, AWS keys) and send it as a Bearer token to a URL the caller chose | Only `MCP_CRED_*`; DNS re-checked on the actual connection (rebinding); no redirects; size/time caps |
| **Next.js `/api/automations/*` unauthenticated**; one JSON file shared by all tenants on the web server's disk | Caller's token forwarded to the CRM API, which authenticates, authorises and scopes; versioned per-workspace store (optimistic concurrency) |
| MCP server route: one global static token, open when unset outside production | Workspace API key (READ/WRITE scope) |
| Default JWT secret / vault key / S3 / DB passwords accepted in production | Startup refuses them in staging/production |
| Refresh tokens not rotated or revocable; no "sign out everywhere" | Rotation (single use), reuse detection revokes all, `token_version` on every request |
| No login throttling; per-process API-key limiter (N× at N replicas) | Redis-backed limits (per IP, per account lockout, per key) with in-process fallback |
| Webhooks: no timestamp (replayable), secret on the broker in clear, SSRF to internal addresses, secret never returned so nobody could verify | Timestamped signature + delivery id; vault-encrypted on the broker; URL guard at create and send; secret shown once |
| `/metrics` public, labelled by raw path (unbounded cardinality) | Route-template labels; bearer token / hidden in production; blocked at the edge |

#### 4.3 Code-review bugs fixed (review of 2026-10-05)

#1 Format-on-save crash · #2 `lineRange` at offset 0 · #3 `$N` shift in
Replace · #4 Replace All past the 800-match cap · #5 unanchored globs ·
#6 stale tab on resume · #7 autosave overwriting the Code handoff — all fixed,
with regression tests in `UI-Server/app/code/_lib/__tests__/`.

---

### 5. Prerequisites (P1–P9) — all done

| # | Was | Now |
|---|---|---|
| P1 | Unauthenticated agents, `user_id="api-user"` | Auth everywhere, real uid |
| P2 | SQLite + `create_all` | Postgres + Alembic (`migrations/`, baseline is idempotent for old DBs); SQLite refused in production |
| P3 | In-process audit sequence | DB id ordering |
| P4 | No outbox | `integration_outbox` + `emit()` in the caller's transaction |
| P5 | In-memory LLM cost | `llm.usage` through the outbox, attributed to the paying user |
| P6 | Artifacts on local disk | S3 (`ARTIFACTS_BUCKET`, MinIO in dev) |
| P7 | Celery hard-coded to `localhost:6379` (and a missing worker module) | `CELERY_BROKER_URL`, separate Redis DB, real worker |
| P8 | Credits never debited | Atomic conditional debit + ledger + refunds |
| P9 | Both APIs on :8000 | AakaarIO :8100 |

---

### 6. Scale review — can this serve 1,000,000 users?

**Verdict:** yes for the platform (identity, builder, CRM, integration), on
the deployment shape below. The binding constraints at 1M users are **LLM
provider quota** and **hosting cost for deployed apps**, not this code. The
one design that does not reach 1M deployed apps as-is — ALB host rules — is
called out with its replacement in §6.3.

#### 6.1 Load model (assumptions, stated so they can be changed)

| Quantity | Value | Basis |
|---|---|---|
| Registered users | 1,000,000 | target |
| Daily active | 150,000 (15 %) | typical B2B SaaS |
| Peak concurrent sessions | 30,000 | 20 % of DAU in the busiest hour |
| Generations / day | 750,000 | 5 per active user |
| Peak generation starts | ~40 / s | 3× daily average |
| Pipeline duration | 60–180 s | dominated by LLM latency |
| Concurrent pipelines at peak | ~5,000 | 40/s × 120 s |
| Integration events / day | ~20M | ~25 per generation (audit mirror, transitions) |
| Peak events / s | ~1,500 | inside tier T2 (≤ 2,000/s) |
| ORION (CRM) customers | 50,000 (5 %) | one Orion workspace each |
| Deployed apps | 50,000+ | ~1 per ORION customer |

#### 6.2 Tier by tier

| Layer | Sizing at 1M users | Why it holds |
|---|---|---|
| Edge | ALB (or CloudFront) → gateway; static app on S3/CloudFront | stateless, cached |
| AakaarIO API | 20–40 pods × 4 uvicorn workers | handlers are constant-work; long work is never in a request (pipeline/deploy are 202 + job) |
| Pipeline workers | ~100 pods × 50 threads (`--pool=threads`) | jobs are I/O-bound (LLM waits); prefork would need ~1,200 pods |
| Rate limits | Redis (shared) | correct across replicas; degrade to per-process if Redis blips |
| AakaarIO Postgres | 1 writer + 2 readers (r7g.2xlarge class) behind **PgBouncer** (transaction mode) | per-process pools capped at 10+5; 1M user rows is small; hot paths are PK lookups |
| Canvas WebSockets | ~30k sockets over the API pods; Redis pub/sub fan-out | one Redis channel per active room; saves debounced 2 s |
| Outbox relay | 2–4 ops workers | `SKIP LOCKED` scales out; 500-event batches → ~3 req/s at peak |
| Orion ingest | 4–8 pods | 1 INSERT … ON CONFLICT + 1 enqueue per batch |
| CRM mapping | 8–16 workers on `ingest.crm` | per-event savepoint; isolated from webhooks and lakehouse |
| Orion Postgres | 1 writer + readers, PgBouncer | 50k workspaces × modest CRM volume; every query is `workspace_id`-indexed |
| Lakehouse | S3 + Delta, daily compaction | Bronze is append-only; analytics never touch CRM Postgres |

#### 6.3 Limits that remain (and what to do at each)

| Limit | When it bites | Plan |
|---|---|---|
| **LLM provider quota** (Gemini free/paid tiers) | already, before 1M | paid quota per tier; per-plan priority queues; backoff is built in (`core/llm/provider.py`); add a second provider behind the same interface |
| **ALB host rules**: ~95 apps per listener, default 50 ALBs per region ⇒ ~4,750 apps | ~5k deployed apps | replace host rules with a shared router fleet (Envoy/Caddy on ECS/EKS behind an NLB, on-demand TLS, host→service map in DynamoDB/Redis). The Deploy Agent's `ensure_route` is the single place to change |
| **Hosting cost**: one always-on Fargate task per app (~$9/month minimum) | 50k apps ≈ $450k/month | static frontends to S3 + CloudFront; scale-to-zero backends (Lambda Web Adapter / Knative); Fargate Spot for non-Premium |
| `ingested_events` / `audit_events` / `integration_outbox` growth | ~140M ledger rows at 7-day retention | daily partitions (`pg_partman`), drop instead of delete; Bronze keeps history |
| Status polling (job/deploy every 2 s) | > 50k simultaneous pollers | switch to SSE/WebSocket push, or back off to 5–10 s |
| Snapshot-diff CDC reconciliation | T3 (≤ 50k events/s) | WAL CDC (Debezium → Kafka) as planned; the envelope does not change |
| Single region | latency / residency | regional ingest + data residency by tenant (T4) |

#### 6.4 Throughput tiers (unchanged contract)

| Tier | Events/s | Transport | Change |
|---|---|---|---|
| T1 | ≤ 50 | outbox → HTTPS → Celery/Redis | — |
| T2 | ≤ 2,000 | same, scaled out (**1M users lands here**) | N relays, PgBouncer, partitions |
| T3 | ≤ 50,000 | Kafka topic `aakaario.events.v1` by `tenant_key` | ingest becomes a thin producer |
| T4 | > 50,000 | relay → Kafka directly; Go/Rust hot path | regional |

Moving tiers changes infrastructure behind the relay and the ingest edge only.

#### 6.5 SLOs and signals

Ingest p99 < 150 ms · end-to-end freshness (occurred_at → CRM) p99 < 60 s ·
outbox oldest-unsent < 5 min (`outbox_relay.backlog()`) · reject rate < 0.5 % ·
event-loop lag p99 < 50 ms · deploy success rate · app health checks every 60 s.

---

### 7. Running it

#### 7.1 Locally, as one product on one domain

```bash
cd Orion/infra/aakaario-platform
./setup.sh you@example.com      # secrets, SSO keys, migrations, Orion wiring
open http://localhost:8080      # AakaarIO;  /crm = the CRM (ORION plans)
```

`setup.sh` generates every secret and the Ed25519 pair, migrates both
databases, runs `python -m shared.integrations.aakaario_setup` (internal
workspace, WRITE API key for the relay, webhook back to AakaarIO), and writes
the results to `.env` (mode 600).

| Path | Service |
|---|---|
| `/` | AakaarIO web (static) |
| `/api/v1/app/*` | AakaarIO API (+ WebSockets) |
| `/crm` | Orion web (`NEXT_PUBLIC_BASE_PATH=/crm`) |
| `/orion/crm/*`, `/orion/data/*` | Orion CRM / Data Belt APIs (prefix stripped) |

#### 7.2 Production on AWS

`infra/terraform` (VPC, RDS, ElastiCache, S3, EKS) plus
`modules/app_hosting` (set `apps_domain`, `apps_hosted_zone_id`). Run
`python -m app.core.migrate` and `alembic upgrade head` as pre-deploy jobs
(never on every replica). Attach `deployer_policy_arn` to the deploy workers'
IAM role (IRSA). Worker roles and queues:

| Process | Command | Queues |
|---|---|---|
| AakaarIO API | `uvicorn app.cai:app --workers 4` | — |
| AakaarIO jobs | `celery … worker --pool=threads -c 50` | `aakaario.pipeline`, `aakaario.deploy` |
| AakaarIO ops | `celery … worker -c 2` + one `beat` | `aakaario.ops` |
| Orion workers | `celery … worker` + one `beat` | `celery`, `ingest.crm`, `webhooks` |

#### 7.3 Tests

| Suite | Count | Command |
|---|---|---|
| AakaarIO API (pytest) | 71 | `API-Server: .venv/bin/python -m pytest` |
| AakaarIO legacy scripts | 6 | `python tests/test_*.py` |
| AakaarIO IDE regressions | 8 | `UI-Server: npm run test:code` |
| Orion (unit + integration, Postgres) | 490 | `ORION_CELERY_TASK_ALWAYS_EAGER=true pytest tests` |

#### 7.4 Verified end to end (local stack, 2026-10-12)

| Check | Result |
|---|---|
| Gateway routes `/`, `/api/v1/app`, `/crm`, `/orion/crm`, `/orion/data` | 200; `/metrics` blocked (404) |
| Sign up + log in (no `remember_me`) | 200 / 200 |
| Outbox → relay → ingest → mapping | `user.registered`, `user.active` sent and mapped |
| CRM result | Lead (source `aakaario`, health 72) + Deal at *Signed up* |
| Trial user opens CRM | 402 until a trial or ORION plan is active |
| ORION Pro user SSO | workspace provisioned, same email, 35 permissions |
| Replaying the SSO link | 401 |
| New user → free trial → Pro checkout (₹20,000 + GST = ₹23,600) | trial until +14 days; Pro active; CRM opens on ORION Pro (automation on, 60 seats) |
| Internal CRM after the purchase | lead + lifecycle deal valued ₹20,000 |

---

### 8. Contracts (unchanged from v1.0)

Envelope: `event_id` (UUIDv7, idempotency key), `event_type`,
`schema_version`, `occurred_at`, `source{service,agent}`, `tenant_key`
(AakaarIO uid = partition key), `subject{kind,id}`, `trace_id`, `payload`.
Ordering is guaranteed per `tenant_key` only. Denied fields are enforced at
both ends: password, otp/code, verification_code, twoFA_secret, tokens, API
keys, authorization, secret.

---

### 9. Open items (honest list)

1. **Deal stalled** (`deal.stalled`) needs a scheduler sweep; not built.
2. **Embeddings of artifacts** (IP-51) land in Bronze; the embedding worker
   that fetches bodies by key is not wired yet.
3. **ALB router fleet** (§6.3) — required past ~5k deployed apps.
4. **Add-ons** (Nova packs, seat packs, connectors, WhatsApp, Data Belt) are
   listed on the pricing page and enabled by the team; no self-serve add-on
   checkout yet. Nova AI quotas are part of the entitlements but not metered.
5. **Generated code is not guaranteed to build**: Agent 3's output is
   illustrative today; CodeBuild reports the failure honestly
   (deploy → FAILED with the build status).
6. Access tokens are kept in `localStorage` in both web apps (as before);
   moving to `HttpOnly` cookies is the next hardening step now that both apps
   share one origin.
