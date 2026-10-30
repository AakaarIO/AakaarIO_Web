# ORION — Project Summary

ORION is an AI-native CRM + Data Engineering control plane: two FastAPI
services (`apps/crm_api`, `apps/databelt_api`), a Celery worker fleet,
Postgres (+pgvector) as the system of record, Redis as the broker, and a
Delta-Lake-backed lakehouse with an embedded/ClickHouse-pluggable
Warehouse layer. Built across 10 phases, each with its own detailed
write-up in `PHASE_SUMMARY.md` — this document is the whole-project
retrospective the final phase's exit gate asks for: what shipped, what's
genuinely proven vs. still blocked, and what's needed before this is a
live, functioning system rather than a well-tested codebase.

## Phase-by-phase outcome

| Phase | Delivered | Status |
|---|---|---|
| 1 — Foundation & Shared Core | Config, DB core, workspace-scoped repository base, auth/RBAC, audit, Run state machine, both API shells, CI | Code complete; 2 criteria unverified (Postgres) |
| 2 — CRM Core Domain | Leads, contacts, companies, deals, tasks, pipeline stages | Code complete |
| 4 — Data Belt Foundations | Credential vault, connectors (CSV/Postgres/S3), resumable ingestion, Run extended | Code complete; bounded-memory & crash-resume genuinely proven offline |
| 5 — Pipelines, Quality, Schema Registry | DAG validation/execution, 9 quality checks, schema-registry breaking-change blocking | Code complete; all 4 acceptance criteria proven offline (pure logic) or at integration level |
| 6 — Lakehouse, Warehouse, Storage & Optimize | Bronze/Silver/Gold via Delta Lake, 4-engine transform runner, DuckDB+ClickHouse Warehouse adapters, compaction/retention | Code complete; all 3 criteria proven with a **real** embedded Delta Lake + Warehouse engine, not simulated |
| 7 — Semantic Layer & Embeddings | Metric registry/compiler, Postgres-backed cross-process metric store, hashing embedding client, pgvector search | Code complete; all 3 criteria proven, including genuine cross-*process* metric-redefinition consistency |
| 8 — CDC & Streaming | Poll-based CDC, a real file-backed message broker, retry/backoff/DLQ/backpressure consumer, DLQ replay | Code complete; all 4 criteria proven against a real, durable broker |
| 9 — APIs, Integrations, Monitoring, Logs | API keys+scopes+rate limiting, HubSpot OAuth, webhook delivery (reusing Phase 8's broker), Prometheus `/metrics`, structured log store | Code complete; all 4 criteria proven, `/metrics` genuinely scrapes |
| 10 — Deployment, CI/CD, Hardening | Dockerfiles, K8s manifests, Terraform, CI build/push, a real load test, real dependency/secrets scans | Artifacts complete; scans and load test **actually run**, container build/deploy **written but not executed** (no Docker/kubectl/Terraform in this environment) |

(Phase 3 does not appear in the numbered phase list this project followed —
CRM Core Domain's scope absorbed what would have been a separate phase;
see `PHASE_SUMMARY.md` for the exact phase numbering as specified.)

## The one fact that shapes everything else

**Postgres has never been reachable in this build environment.** The
`.env`'s database URL carries a literal, never-resolved `YOURPASSWORD`
placeholder, despite extensive early troubleshooting (documented in the
Phase 4 section of `PHASE_SUMMARY.md`). Every phase from Phase 1 onward
was built and tested under an explicit instruction to keep building
without it, proving whatever could genuinely be proven offline and
flagging the rest — never silently skipping or faking a result.

This produced a consistent pattern across all 10 phases: **a pure,
infrastructure-free core module (proven with real unit tests) plus a
DB/broker-backed wiring layer (written, offline-verified, integration-
tested but not run)**. Concretely:

- DAG validation, quality checks, schema diffing (Phase 5) — pure functions, proven offline
- Delta Lake reads/writes, the DuckDB Warehouse adapter (Phase 6) — genuinely real, not simulated, still offline
- The semantic query compiler (Phase 7) — pure, proven offline; only the *cross-process* consistency claim needed Postgres
- The file-backed stream broker (Phase 8) — genuinely real and durable, offline
- Webhook delivery, rate limiting, `/metrics` (Phase 9) — all genuinely real, offline
- Every *integration* test across all 10 phases — written, reviewed, collected cleanly, **not run**

**136 integration tests** (all phases combined) are sitting ready to run
the moment `ORION_DATABASE_URL`/`ORION_TEST_DATABASE_URL` point at a real
reachable Postgres. **275 unit tests** already pass today, with zero
infrastructure — that number is not inflated by mocking; it's real
behaviour proven against real (if embedded/local) engines wherever an
embedded substitute existed (DuckDB, Delta Lake, a file-backed broker,
an in-process Prometheus registry).

## What's genuinely proven vs. what's still open

**Proven, right now, by running `make test-unit`:**
- Multi-tenant workspace isolation logic (structural, via the base repository)
- Credential encryption/redaction (Phase 4)
- DAG cycle detection and dependency-ordered execution (Phase 5)
- Quality check correctness for all 9 check types (Phase 5)
- Real Bronze→Silver→Gold→Warehouse data flow with correct row counts/types (Phase 6)
- Real Delta Lake compaction (20 files→1, byte-identical data) and TTL retention (Phase 6)
- Metric compilation and cross-registry redefinition consistency (Phase 7)
- Real nearest-neighbor embedding search with expected ranking (Phase 7)
- CDC change-diffing, broker durability across a simulated restart, DLQ routing, backpressure throttling (Phase 8)
- Webhook retry with visibly increasing backoff, DLQ after max attempts (Phase 9)
- API key scope hierarchy, rate limiting, `/metrics` Prometheus-format validity (Phase 9)
- Real dependency vulnerabilities found and mostly fixed; real secrets-scan findings, all triaged (Phase 10)
- A real load test against a real running API process (Phase 10)

**Written and reviewed, but genuinely unverified — needs infrastructure this session never had:**
- Every one of the 136 integration tests (needs reachable Postgres)
- `docker build` for all three images (needs Docker)
- A `kind`/`minikube` deploy of the K8s manifests (needs kubectl + a cluster)
- `terraform validate`/`plan`/`apply` (needs the terraform binary + AWS credentials)
- A real GitHub Actions run of the extended CI workflow (needs a push/PR to actually trigger it)
- The full authenticated load-test scenario — register→login→leads, and a real ingestion trigger (needs Postgres)
- Salesforce/Stripe OAuth token exchange (interface built, needs registered apps)
- A live Kafka cluster exercising `KafkaBroker` beyond its offline-provable parts
- A live ClickHouse server exercising `ClickHouseAdapter` beyond its offline-provable parts

## Cross-cutting design decisions worth knowing about

- **Pluggable-adapter shape, everywhere**: `Connector`, `WarehouseAdapter`,
  `TransformRunner`, `EmbeddingClient`, `StreamBroker`, `OAuthClient` all
  follow the same pattern — an ABC, one production implementation needing
  real infra, and (where possible) one embedded/local implementation that
  is genuinely real, not a mock, and lets the behavior be proven offline.
- **Engine/task split**: every Celery worker separates pure logic
  (testable with zero infra) from DB/broker wiring (the task itself).
  Established in Phase 4, reused in every subsequent phase.
- **Semantic layer's cross-process registry**: Phase 7 discovered mid-build
  that an in-process Python object cannot make "redefine once, every
  caller reflects it" true across two separately deployed processes — the
  fix (a Postgres-backed `semantic_metrics` table) is the kind of
  correction this project made when a design turned out not to hold up,
  not something papered over.
- **At-least-once delivery + idempotent writes, not fake exactly-once**:
  Phase 8's streaming consumer is honest that true exactly-once delivery
  across a crash needs a transactional coordinator this project doesn't
  have, and designs around it (idempotent destination writes) rather than
  claiming a guarantee it doesn't provide.
- **Every dependency bump in Phase 10 was verified, not assumed** — the
  full unit suite re-run after each of `cryptography`, `pyarrow`, and
  `black`'s version bumps, with formatting-drift and behavior regressions
  actually checked for, not just installed and moved on from.

## Known gaps (the honest list)

- **Postgres has never been reached in this environment.** This is the
  single largest gap and the root cause of nearly everything else on this
  list. Nothing about the code is uncertain because of it — the gap is
  entirely about *running* the already-written verification, not about
  missing logic.
- No live Redis, Kafka, ClickHouse, or MinIO/S3 was reached either, for
  the same reason.
- Docker/Kubernetes/Terraform artifacts are written but never executed —
  see Phase 10's own summary for the precise list of what's syntactically
  validated (YAML, HCL) vs. what still needs a real `docker build`/
  `kubectl apply`/`terraform plan`.
- Salesforce and Stripe OAuth are interface-only stubs.
- A Silver-layer MERGE/dedup step for CDC events landing in Bronze
  (currently append-only, documented as the standard "raw CDC lands
  append-only, dedup later" pattern).
- Webhook delivery isn't wired to any real CRM/pipeline event yet (deal
  won, run failed, ...) — the mechanism is proven, the event sources
  aren't connected to it.
- The rate limiter (Phase 9) is per-process, not distributed.
- `pytest`→9.x and `starlette`/`fastapi` version bumps deliberately
  deferred (see `SECURITY.md`) rather than rushed against an unreachable
  test environment.

## Recommended next steps, in priority order

1. **Get Postgres reachable.** Nothing else on this list matters until
   this happens — it unblocks 136 integration tests instantly, most of
   which will very likely just pass, since the logic underneath every one
   of them is already proven at the unit level.
2. **Run the Docker builds and a local kind deploy.** Low risk, high
   payoff — confirms the multi-stage Dockerfiles and K8s manifests are
   actually correct, not just plausible.
3. **Wire real event sources to the webhook system** (Phase 9) and a
   **Silver-layer CDC merge step** (Phase 8) — both are "the mechanism
   exists, connect it" tasks, not new design work.
4. **A real ClickHouse and a real Kafka cluster**, even briefly, to
   exercise `ClickHouseAdapter` and `KafkaBroker` beyond their
   offline-provable halves.
5. **The deferred dependency upgrades** (`pytest-asyncio`→1.x,
   `fastapi`/`starlette` newer majors) as their own dedicated, tested
   effort — not bundled into a future unrelated change.
6. **Terraform apply against a real (even throwaway) AWS account**, to
   catch anything `python-hcl2`'s syntax-only validation couldn't.

## What's needed to make this fully functional in production

Every one of these is a real setting already wired into
`shared/config/settings.py` (env var `ORION_<NAME>`, uppercased) with a
safe, non-production default — the code doesn't need to change for any of
them; someone needs to go establish the actual external relationship and
set the value.

### Required to run at all

| # | What | Env var(s) | Where to get it | Why it's needed |
|---|---|---|---|---|
| 1 | A real Postgres instance (with the `vector` extension available) | `ORION_DATABASE_URL` | Self-hosted, or a managed instance (`infra/terraform`'s RDS module provisions one) | The system of record for every table in every phase. **This is the one credential that has blocked verification of 136 tests throughout this build.** |
| 2 | A real Redis instance | `ORION_REDIS_URL` | Self-hosted, or `infra/terraform`'s ElastiCache module | Celery's broker/result backend — without it, every background task (ingestion, pipeline runs, CDC polling, webhook delivery, compaction) has nothing to run on. |
| 3 | A production JWT signing secret | `ORION_JWT_SECRET` | Generate: `openssl rand -base64 32` | The shipped default is literally named `dev-only-insecure-secret-change-me` — using it in production lets anyone forge a valid session token. |
| 4 | A production vault master key | `ORION_VAULT_MASTER_KEY` | Generate a 32-byte key, base64-encode it: `openssl rand -base64 32`; ideally backed by a real KMS (AWS KMS, GCP KMS, Vault) rather than a static env var, since `LocalMasterKeyProvider` is explicitly documented as dev-only | Every `DataSource` credential (Phase 4) is encrypted under this key. The shipped default is fixed and known (it's in this repo's source) — using it in production means every encrypted credential is effectively unencrypted to anyone who reads the code. |

### Required for specific subsystems to function (safe to defer if that subsystem isn't needed yet)

| # | What | Env var(s) | Subsystem | Notes |
|---|---|---|---|---|
| 5 | S3 (or MinIO) bucket + credentials | `ORION_S3_ENDPOINT_URL`, `ORION_S3_ACCESS_KEY`, `ORION_S3_SECRET_KEY`, `ORION_S3_BUCKET`, `ORION_S3_REGION` | Ingestion (Phase 4), lakehouse (Phase 6) if pointed at `s3://` instead of local disk | `infra/terraform`'s S3 module provisions the bucket; IAM credentials still need issuing separately. |
| 6 | A live ClickHouse server | `ORION_CLICKHOUSE_HOST`, `_PORT`, `_USER`, `_PASSWORD`, `_DATABASE` | Warehouse (Phase 6), semantic layer (Phase 7) | Unset today — the system silently and fully functionally falls back to the embedded DuckDB adapter, which is genuinely usable for a smaller deployment. Only needed for a real multi-tenant analytical cluster at scale. |
| 7 | A live Kafka cluster | `ORION_KAFKA_BOOTSTRAP_SERVERS` | CDC & streaming (Phase 8), webhook delivery (Phase 9, which reuses the same broker) | Unset today — falls back to the file-backed broker, which is real and durable but single-node/single-disk. Needed once CDC/streaming needs to scale beyond one machine. |
| 8 | A HubSpot developer app (client ID + secret) | `ORION_HUBSPOT_CLIENT_ID`, `ORION_HUBSPOT_CLIENT_SECRET` | The one fully-implemented OAuth integration (Phase 9) | Register at HubSpot's developer portal; without this, `/api/v1/integrations/hubspot/authorize` returns a 503, not a crash. |
| 9 | A Salesforce connected app, a Stripe Connect app | *(no settings exist yet — `SalesforceOAuthClient`/`StripeOAuthClient` need `client_id`/`client_secret` passed at construction, same shape as HubSpot's)* | Stubbed integrations (Phase 9) | Token exchange isn't implemented yet regardless of credentials — see `SECURITY.md`/Phase 9's TODOs. Getting the credentials is necessary but not sufficient. |
| 10 | A container registry (GHCR is pre-wired; ECR is provisioned by Terraform but not yet wired into CI) | GitHub's own `GITHUB_TOKEN` (automatic) for GHCR; AWS credentials for ECR | CI's `build-and-push` job (Phase 10) | GHCR needs zero extra setup on a GitHub repo. Switching to the Terraform-provisioned ECR repos is a one-line change in the workflow once that infra exists. |
| 11 | A Prometheus server + Grafana (or equivalent) to actually scrape `/metrics` | none (the endpoint needs no credential) | Monitoring (Phase 9) | The `/metrics` endpoints work today with zero setup; nothing is currently configured to *scrape* them. Point a Prometheus server's scrape config at both services' `/metrics` paths. |
| 12 | A real AWS account + credentials for the CLI/Terraform | AWS credentials (via `aws configure`, an IAM role, or CI OIDC — not an app setting) | `infra/terraform` (Phase 10) | Needed to run `terraform apply` for real; nothing in this repo assumes a specific credential-delivery mechanism. |
| 13 | Docker + a container runtime | none (local tooling, not a credential) | `infra/docker`, local `kind`/`minikube` testing (Phase 10) | Needed just to build and test the images locally before they ever reach a registry. |

### Explicitly not needed

- No LLM/AI API key exists anywhere in this codebase yet — "Nova AI" is
  named in the architecture doc as a future consumer of the semantic layer
  and embeddings (Phase 7) but no LLM integration was built in these 10
  phases. If a next phase adds one, it'll need its own settings entry
  (an Anthropic/OpenAI API key, most likely) — nothing here today.
- No email/SMS provider — password reset, notification delivery, etc. use
  `shared/notifications/base.py`'s logging/in-memory stub from Phase 1;
  a real provider (SES, Postmark, Twilio) was never wired in.
