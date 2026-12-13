# System design review (DDIA)

**Links:** ← [System map](system-map.md), [AWS](aws.md) · → [Open items](open-items.md), [Decisions and rules](decisions-and-rules.md)

Review of AakaarIO's architecture against *Designing Data-Intensive Applications*
(Martin Kleppmann): reliability, scalability, maintainability, and data-system design.
Written 2026-12-13.

## Where we are

| Part | Today |
|---|---|
| Deployables | 7: website, `aakaario-api`, `crm-api`, `databelt-api`, `orion-web`, `orion-worker`, `orion-beat` |
| `API-Server` | A monolith with about 90 tables: auth, Boss pipeline, deployer, billing (ACE), catalog, maintenance, SEO, canvas |
| Data | One Postgres server (databases `aakaario` and `orion`), one Redis, ORION lakehouse files |
| Hardware | One EC2 server for everything |
| Long jobs | Boss runs and the outbox relay run inside the API web process (`uvicorn --workers 2`) |

## Scorecard

| DDIA principle | Us | Verdict |
|---|---|---|
| Ch. 1 Reliability: no single point of failure | One server, one disk; backups on the same disk | Weak |
| Ch. 1 Scalability: scale the hot path separately | Minutes-long LLM jobs share 2 processes with login and payments | Weak |
| Ch. 1 Maintainability: clear boundaries | 90 tables in one codebase; modules read each other's tables | Medium |
| Ch. 4 Encoding and schema evolution | Alembic migrations; migrate step before deploy | Good |
| Ch. 5 Replication | No database replica, no off-server copy | Missing |
| Ch. 7 Transactions | Credits reserve → meter → settle; idempotent Razorpay settlement | Good |
| Ch. 8 Faults in distributed systems | Boss runs use leases, heartbeats and recovery | Good |
| Ch. 11 Avoid dual writes; use a log | Transactional outbox feeds ORION | Good |
| Ch. 12 Derived data (source of truth → derived views) | No such split for user/AI data | Missing |

## Microservices or not

DDIA's guidance: split where **load, failure or data profiles differ**, not by feature
count. Every split adds network failures, consistency problems and operations work.

**Decision: modular monolith, plus three extractions.**

1. **Generation workers** (first). Boss runs move out of the API into worker containers
   that pull jobs from a queue. The lease code already supports this. The API stays fast;
   workers scale on their own.
2. **Deployer / sitehost.** It builds and runs customers' code: a different security and
   resource profile. Isolate it as its own service, later its own machine.
3. **AI data pipeline** (new). Owns interaction capture, embeddings and training exports.

Auth, billing/ACE, catalog and projects stay in the core API: they need shared
transactions.

Inside the monolith:
- each module owns its tables, with a Postgres schema per module
- no cross-module table access
- modules talk only through function interfaces or outbox events

## User prompt and response data (for project context and future training)

**Today:** a `Prompts` table holding only the prompt text (max 512 characters). It has no
response, no project, no model, no version and no consent. It can't support context
or training.

**Design: an immutable log as the source of truth; everything else is derived (ch. 11–12).**

```
user prompt + AI response
      │
      ▼
interaction_events   (append-only; source of truth)
  id, user_id, project_id, session_id, turn, role, content_ref,
  model, prompt_version, tokens, cost, latency, feedback,
  consent_flags, schema_version, created_at
      │  outbox → worker
      ├──► project context   pgvector embeddings + per-project summaries → retrieval
      ├──► analytics         daily Parquet, partitioned by date           → dashboards
      └──► training sets     consented, PII-redacted, versioned           → fine-tuning
```

Rules from day one:
- **Consent:** two separate flags: "use for my project context" and "may be used for
  training". Only training-consented rows enter training sets.
- **Right to erasure** (India DPDP Act; GDPR for EU users): encrypt each user's content
  with a per-user key. Deleting the key erases it everywhere, including old Parquet files
  (crypto-shredding).
- **PII redaction** before anything reaches a training set.
- **`schema_version` on every event,** so old and new data stay readable (ch. 4).
- **Derived data is rebuildable:** when the embedding model changes, rebuild from the log.
- **Large content** (long responses, generated code) goes to object storage (S3); rows
  hold a pointer.

## Priority order

1. Off-server backups and EBS snapshots
2. Generation workers out of the API process
3. `interaction_events` log with consent, per-user keys and schema versions, before collecting real user data
4. pgvector project context derived from the log
5. Module boundaries in `API-Server` (schema per module)
6. Isolate the deployer
7. When traffic needs it: Postgres replica or RDS, more servers, a real queue
