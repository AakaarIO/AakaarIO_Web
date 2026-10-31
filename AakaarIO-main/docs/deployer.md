# AakaarIO Deployer Engine

## Status and repository assessment

This implementation is in `Aakaar.Io-main`, the checkout containing the IDE's open
API environment files. The parent workspace contains other copies and unrelated
uncommitted changes; those have not been synchronized or reset.

The platform uses FastAPI, SQLModel/SQLAlchemy, JWT bearer authentication, SQLite
by default, and a Next.js frontend. Boss coordinates Blueprint, Backend and
Frontend generation; its automatic deploy stage was disabled. Canvas documents
and generation project IDs do not provide a reliable authenticated ownership
boundary: the existing pipeline uses `api-user`. There is no existing Maintenance
Agent implementation, deployment provider, durable deployment queue, or verified
cloud account in this checkout.

The engine therefore creates **server-assigned applications owned by the JWT
principal**, with preview/staging/production environments. It does not let a
caller claim a canvas or generation project by submitting its ID. An application
is the deployment project/tenant boundary in this version. Source export and
agent clients use the same owner-authorized API.

The implementation contains a real Docker adapter, but **a live deployment has
not been verified on the development workstation**. Docker is absent there.
Configure and acceptance-test the separate Linux worker before production use.
The local integration tests use an explicitly fake provider boundary, not a
simulated provider in the application. API startup never starts a build worker.

## Architecture

```mermaid
flowchart LR
    UI[Deployment dashboard / Canvas export] --> API[JWT + owner-scoped API]
    Agents[Authorized Boss / Maintenance clients] --> API
    API --> DB[(Applications, queue, releases, encrypted secrets, audit)]
    Worker[Exclusive Linux worker] --> DB
    Worker --> Build[gVisor build sandbox]
    Build --> Proxy[Allowlisted dependency proxy]
    Worker --> Scan[Bounded security scanner]
    Worker --> Artifact[Immutable image archive + checksum + provenance]
    Artifact --> Runtime[Read-only runtime on per-release internal network]
    Worker --> Ingress[Atomic Traefik file routes + ACME]
    Ingress --> Runtime
    Worker --> Verify[Public TLS + status + release-header checks]
```

Only the dedicated worker can operate Docker or host firewall rules. Customer
containers receive neither the daemon socket nor worker/platform credentials.
The API uses the database only. Production uses a shared PostgreSQL database;
SQLite supports control-plane development and tests, not cross-host queue files.

`app/deployer/contracts.py` defines strict versioned requests;
`service.py` enforces ownership, idempotency, quotas and transitions;
`frameworks.py` makes build plans; `provider.py` owns Docker, artifacts, routing
and verification; `worker.py` owns queue execution, recovery and monitoring.
`domains.py` and `http_checks.py` handle DNS and pinned public HTTPS connections.
`dns_provider.py` provides the reviewed Cloudflare DNS adapter and durable
authorization queue.

### Lifecycle and concurrency

```
queued -> validating -> building -> deploying -> verifying -> activating -> live
queued -> rolling_back ----------> deploying -> verifying -> activating -> live
queued -> validating ------------> deploying -> verifying -> activating -> live (promotion)
live -> retired (runtime stopped, artifact retained) / expired (preview removed)
pre-activation state -> failed / cancelled
activating -> live / failed (only after restoring the prior traffic route)
```

The database is the durable queue. An OS file lock covers the entire worker
lifetime, including routing side effects. Run exactly **one worker per provider
root and database**, on one host. Do not run independent copies with separate
lock files against the same provider. Work is serialized, so deployments cannot
race an application's active release. API enqueues use an application row write
lock, unique `(application_id, request_key)`, and a request-content hash.

Cancellation is allowed before activation. A database conditional update fences
the activation boundary against concurrent cancellation. Activation is a file
rename followed by public HTTPS verification. The active database pointer changes
only after verification. This is a recoverable two-system operation, not a
distributed transaction. There may be a short traffic exposure during a failed
switch. On failure the prior route is restored and verified. Failed restoration
leaves `activating / RECOVERY_REQUIRED`, stops the worker and blocks subsequent
releases until recovery succeeds.

After process interruption, the new exclusive worker restores any interrupted
activation, cleans abandoned resources, and marks incomplete releases failed.
Queued requests survive. Retry creates a new release from the recorded source;
it never mutates a completed artifact. Build/security/readiness calls have bounded
deadlines. Readiness and activation retry checks with bounded polling. Automatic
whole-job retries are deliberately not enabled: invalid code and failed scans
must not create retry storms. Operators or owners request an explicit retry.

### Data model

| Table | Responsibility / key constraints |
| --- | --- |
| `deploy_applications` | Application/project ownership, indexed owner |
| `deploy_environments` | Unique application/environment, active and previous release |
| `deploy_releases` | Build job and release, source snapshot/hash, config, status, immutable image digest, runtime, health, expiry; unique application/idempotency key |
| `deploy_logs` | Ordered, timestamped bounded build/lifecycle entries, indexed deployment |
| `deploy_runtime_samples` | Latest bounded runtime log and resource sample per release |
| `deploy_secrets` | Unique application/environment/name, Fernet ciphertext |
| `deploy_domains` | Unique hostname, ownership challenge, DNS/TLS status and certificate expiry |
| `deploy_build_profiles` | Per-application default framework, service-root and runtime settings |
| `deploy_dns_connections` | Encrypted DNS provider credential, scoped to one application |
| `deploy_dns_changes` | Immutable reviewed DNS plan and worker execution state |
| `deploy_audit` | Append-only configuration/release actions, DB-enforced UPDATE/DELETE rejection |
| `deploy_worker` | Worker heartbeat and queue readiness |

BuildJob, BuildArtifact, RuntimeInstance, HealthCheck and resource observations
are represented on release/sample records rather than empty standalone tables.
Provider configuration is operator environment configuration; deployment policy
is strict typed configuration plus enforced provider capabilities. No billing
records, fictional metrics or provisioned databases are created.

Migration: `python -m app.deployer.migrate`. It adds `deploy_*` tables and audit
triggers without changing existing tables. API initialization installs it too,
following the repository's existing `create_all` convention. This is initial
schema v1; subsequent releases need an explicit versioned migration rather than
assuming `create_all` changes columns. Back up the database before upgrades.

## Provider contract and supported applications

| Application | Build | Start / limitations |
| --- | --- | --- |
| Static text HTML/CSS/JS | No dependency install; requires `index.html` | Python static server on configured port; text files only |
| React/Vite | `npm ci`, build script, optional test; checks output `index.html` | Fixed SPA-aware Node static server; default `dist` |
| Next.js SSR | `npm ci`, build script | `next start` on `0.0.0.0`; **never** assumed to be static |
| Node/Express | `npm ci`, optional build/test | `npm start` or explicit start command; bind `0.0.0.0:$PORT` |
| Python | `pip --require-hashes` in a project virtualenv; optional build/test | Explicit start command; all transitive requirements must have hashes |

Node 22 and Python 3.13 are the initial operator-selected runtimes. Select a
verified image digest for each. Framework and dependency versions are frozen by
the submitted lockfiles and base-image provenance. npm is the supported JS
package manager; yarn/pnpm require another adapter. Submitted Dockerfiles are
rejected. A Next.js service can use the normal server runtime or an explicitly
selected static-export runtime. A deployment may select a service root directory
within a repository; only that subtree is copied into its build sandbox.

Each sandbox runs as UID/GID 1000, drops all capabilities, uses `runsc`, prohibits
new privileges and has CPU, memory, PID, descriptor, disk and log limits. Builds
are writable within a 4 GiB Docker writable-layer quota. Runtime roots are
read-only with a bounded `/tmp`. Applications needing filesystem writes outside
`/tmp` (including some Next.js image/cache features), persistent volumes or network
database access require additional provider work and must fail validation/health
checks rather than receiving broader privileges silently.

Each build/runtime gets a separate **internal** network. An INPUT firewall rule
blocks access to worker host services through its bridge. Build networks connect
only to the controlled package proxy; runtime networks connect only to ingress.
Runtime outbound database/API access is currently disabled. The proxy rejects
private/metadata addresses before allowing HTTPS CONNECT to approved registries.
Do not expand its allowlist to arbitrary URLs. Package scripts requiring direct
downloads outside the allowlist fail with actionable build output.

Security inspection uses an operator-pinned Trivy image in a separate sandbox.
HIGH/CRITICAL dependency findings or detected secrets block release. Database
download/scanner failures also block it. There is no bypass switch. A scanner
digest must be explicitly selected and verified; do not assume a mutable tag is
safe. Source checks are defense in depth, not proof that arbitrary code is safe.

Artifacts are immutable local image archives under `DEPLOY_ROOT/images` with
SHA-256 checksums, image IDs, source hashes, framework, base image and build
configuration metadata. Archives restore missing Docker images after checksum
verification. This provider requires an encrypted, backed-up persistent worker
disk; object storage/registry replication is a future adapter. Source and archive
files are not exposed by the API. Active + previous production/staging runtimes
remain available; older runtimes retire while their artifacts remain restorable.
Previews expire after seven days. Do not delete a source archive still referenced
by a promotion/rollback; the runbook below describes retention limitations.

## API and agent contract

Base: `/api/v1/app/deployer`. Every endpoint requires the platform's existing
`Authorization: Bearer <JWT>` with `uid`. No anonymous webhook or agent bypass is
provided. App ownership failures return 404. Request validation omits submitted
values from error responses so secrets do not get echoed.

| Method | Relative path | Result |
| --- | --- | --- |
| GET | `/capabilities` | Actual support flags and worker heartbeat |
| GET/POST | `/applications` | Owned applications / create application |
| GET | `/applications/{id}` | Environment pointers and stable URLs |
| GET/POST | `/applications/{id}/deployments` | History / enqueue (202) |
| GET | `/applications/{id}/deployments/{release}` | Safe deployment DTO |
| GET | `…/{release}/logs?after=0` | Cursor-based log batch (max 200) |
| GET | `…/{release}/runtime` | Health and latest resource/log sample |
| POST | `…/{release}/cancel` | Request safe cancellation |
| POST | `…/{release}/retry` | Rebuild recorded source as a new release |
| POST | `…/{release}/rollback` | Reuse a successful same-environment artifact |
| POST | `…/{release}/promote` | Reuse artifact in staging/production |
| GET/PUT | `/applications/{id}/build-settings` | Read/save application build defaults |
| GET | `/applications/{id}/secrets/{environment}` | Names and masked values only |
| PUT/DELETE | `/applications/{id}/secrets/{environment}/{name}` | Rotate/revoke future runtime configuration |
| GET/POST | `/applications/{id}/domains` | DNS/TLS status / reserve hostname |
| POST | `/applications/{id}/domains/{domain}/verify` | Queue ownership/routing/TLS checks |
| DELETE | `/applications/{id}/domains/{domain}` | Queue safe removal of an application HTTPS route |
| GET/PUT/DELETE | `/applications/{id}/dns/connection` | Inspect, connect or remove encrypted Cloudflare credentials |
| GET | `/applications/{id}/dns/zones` | Discover zones available to the connected credential |
| POST | `/applications/{id}/dns/plans` | Prepare a non-destructive DNS change plan |
| POST | `/applications/{id}/dns/plans/{plan}/approve` | Explicitly authorize a reviewed plan |
| POST | `/applications/{id}/analyze` | Deterministically validate source without executing it |

Create/retry/rollback/promote require an 8–128 character `Idempotency-Key`.
Identical key + body returns the same release. Different payload + same key is
409. Enqueue and destructive operations are rate limited. Default per-app quota
is five pending and 100 historical releases; per owner 20 applications; ten
custom domains per application; source <=500 text files and 2 MB. Requests above
2.2 MB are rejected before JSON parsing. An operator reverse proxy should enforce
the same body and request-rate limits across API replicas.

Create example (no real credentials):

```json
{
  "environment": "preview",
  "strategy": "blue_green",
  "revision": "commit-or-source-label",
  "files": {"index.html": "<!doctype html><title>Hello</title><h1>Hello</h1>"},
  "config": {"framework": "auto", "health_path": "/", "port": 3000}
}
```

Promotion body: `{"environment":"production"}`. It reuses the tested image and
snapshots **target-environment** runtime secrets. A rollback also uses current
runtime secrets; it never changes a database. Retries rebuild recorded source.
Required environment names can be declared with `config.required_env`.

Boss/Blueprint/Frontend/Backend may supply source and config hints through these
contracts. Boss must carry the authenticated owner's token and use that owner's
application. It must never use the existing hardcoded `api-user` identity to
deploy. Generation is intentionally not auto-published, since its current review
and ownership contracts are insufficient. Maintenance clients can consume health,
runtime logs and lifecycle events and request owner-authorized recovery. There
is no implemented Maintenance Agent to wire to, and this change does not invent
one. The agents status endpoint points callers to the deployer capabilities API.

## Dashboard

Open `/deployments`, or Canvas → File → Deployment dashboard. “Deploy HTML
preview” hands off the existing canvas HTML export for review. This export uses
the existing CDN-based Tailwind preview; it is not a rewritten or inferred React
production app. Full applications use the source-folder picker or source-map API.

The dashboard displays real queue, lifecycle, logs, DNS, certificate and runtime
records. Source folder selection excludes `.env`, dependencies and caches;
binary uploads are rejected. No secret values are persisted in browser storage.
The canvas handoff stores only exported source temporarily in session storage.
Production deployment, cancellation and rollback ask for confirmation. There is
no deployment-success timer or canned live status. All controls tolerate an
unconfigured provider or offline worker.

## Local verification

```powershell
cd API-Server
python -m pip install -r requirements-deployer.txt
python tests/test_deployer.py
python -m app.deployer.migrate
# Run the platform normally; leave DEPLOY_ENABLED=false until infrastructure exists.
```

```powershell
cd UI-Server
npm run build
```

Tests create temporary databases and fake provider boundaries. They cover owner
isolation, forged/missing auth, lifecycle ordering, required secrets, encryption,
idempotency, build failures, readiness failure, cancellation, recovery, rollback,
quota enforcement, audit immutability and DNS failure. They do not validate a
Docker daemon, package registry, Linux firewall, certificate authority or live URL.

## Dedicated worker installation

1. Provision a dedicated Linux VM and encrypted persistent storage. Install Docker
   with the `overlay2` driver on XFS with project quotas (`pquota`), iptables and
   gVisor's `runsc` Docker runtime. Ensure adequate CPU/RAM for a 2 GiB scanner plus
   ingress and retained application instances. The worker refuses ordinary runc.
2. Install this API package and `requirements-deployer.txt` into a Python 3.13
   virtualenv. Do not copy the platform's `.env` or LLM/OAuth/SMTP credentials onto
   the worker. Use a deployer-only PostgreSQL role and `/etc/aakaar/deployer.env`.
   Install the schema using a migration role first. Production API startup follows
   the repository's DDL-on-start convention; restrict worker credentials separately.
3. Copy `infra/deployer/worker.env.example` and fill in the database connection,
   base domain and a generated Fernet key. Put the same key in the API's
   `DEPLOY_SECRET_KEY`. Generate with
   `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`
   locally, store it in your secret manager and protect the file mode (0600).
4. Choose verified digest references for the Node, Python, scanner, Traefik and
   Squid images. Pre-pull worker images administratively. This is deliberately an
   operator task: the worker does not pull arbitrary user-specified images.
5. Create `${DEPLOY_ROOT}/routes`, `images` and `work` (worker-private except the
   ingress read-only routes mount). Point wildcard DNS `*.apps.example.com` at the
   ingress's public address. Use a separate registrable domain from the platform
   to isolate tenant cookies, service workers and origins. Open inbound 80/443
   for ingress and ACME. Do not expose Docker, database or proxy ports publicly.
6. `docker compose --env-file /etc/aakaar/deployer.env -f infra/deployer/compose.yaml up -d`.
   The egress proxy has no published host ports; its allowed registry list must
   satisfy your reviewed lockfiles and scanner database endpoints. Use ACME's
   staging directory during infrastructure testing, then trusted production
   certificates for the worker's strict HTTPS checks.
7. Install `worker.service`, adapting paths. Enable/start with systemd. The
   dedicated worker requires Docker/firewall privileges; do not run it on the
   control-plane machine. `DEPLOY_ROOT` must be the same directory mounted by
   ingress. It must not be shared by independently operating worker hosts.
8. Set the API's `DEPLOY_ENABLED=true` and `DEPLOY_BASE_DOMAIN` once ready. Confirm
   `/capabilities` shows a recent worker heartbeat. The API does not require Docker.
9. Run the live acceptance procedure below before customer traffic. Record the
   tested image digests, Docker/kernel/runtime versions and infrastructure sizing.

Official references: [Docker resource constraints](https://docs.docker.com/engine/containers/resource_constraints/),
[writable-layer disk quotas](https://docs.docker.com/reference/cli/dockerd/),
[Traefik file provider](https://doc.traefik.io/traefik/reference/dynamic-configuration/file/).

## Live acceptance procedure (requires infrastructure)

Deploy a static fixture, locked Vite app, Next.js SSR route and Node `/health`
service. Verify independent HTTPS URLs, the expected release header, stable
production switching and checksum metadata. Repeat with a Python hashed lockfile.
Use actual external HTTP requests; do not substitute an internal container ping.

Then inject: invalid build command; out-of-memory build; build timeout; dependency
vulnerability; source secret; unhealthy response; runtime exit; cancellation;
worker termination during build and during activation; provider outage; corrupt
saved artifact; missing Docker image; wrong DNS TXT/CNAME; failed ACME issuance;
an attempted metadata/host/other-tenant connection; disk exhaustion; and duplicate
requests across API processes. Confirm previous production stays reachable or is
restored, logs remain tenant-isolated/redacted, and incomplete resources clean up.
Test promotion and rollback after preview expiry and after worker restoration
from backup. Database migrations are rejected, never automatically executed.

## Operations, costs and remaining work

This is a **single-worker pilot provider**, not a claim of validated production
capacity or zero downtime. Costs include the worker VM, retained runtimes,
encrypted artifact disk and backup storage, PostgreSQL, public bandwidth and DNS.
No paid infrastructure has been created. Size and price these against the selected
provider's current quotes and measured workload. One build at a time bounds build
concurrency; retained runtime CPU/memory limits still require host admission
planning. There is no autoscaling or billing attribution implementation.

Back up PostgreSQL, image archives/metadata, routes, the secret encryption key and
the Traefik ACME volume together. Restore first to an isolated worker; verify
archive checksums and public routes before resuming the queue. Never copy a SQLite
file while writers are active. Fernet key loss prevents decryption of stored
secrets; rotating the master key requires re-encrypting both references and release
snapshots. Application secret updates affect future releases only. For immediate
revocation, rotate at the external service and redeploy affected releases.

Build logs are capped to the final 150 lines / 4,000 characters per line; runtime
samples to 4,000 characters. Docker keeps two 5 MB log files per instance. The
worker retires all but active/previous non-preview runtimes and expires previews
at seven days. Historical release records/artifacts remain until explicit operator
retention work; the 100-release cap prevents unbounded per-app growth. Never run
`docker system prune` indiscriminately: it can remove rollback images. Full
reference-aware historical garbage collection and object-store replication remain
to be added. Use the persistent-disk free-space guard and operator monitoring.

| Diagnostic | Check / recovery |
| --- | --- |
| Worker offline | service journal, database reachability, correct key, existing worker lock |
| `IMAGE_PIN_REQUIRED` | replace mutable/empty image references with verified digests and pre-pull |
| `SANDBOX_REQUIRED` | install/configure gVisor; do not disable sandboxing |
| `PROVIDER_ERROR` at create | XFS quotas, local Docker context, privileges, image availability |
| `BUILD_FAILED` | bounded build log, lockfile consistency, command, RAM and proxy allowlist |
| `SECURITY_SCAN_FAILED` | vulnerabilities/secrets or scanner DB connectivity; no bypass |
| `HEALTH_CHECK_FAILED` | correct bind/port/path/status, writable-path requirements, DNS and TLS |
| `ACTIVATION_FAILED` | ingress route watcher and TLS reachability; prior route is restored |
| `RECOVERY_REQUIRED` | stop new work; restore ingress reachability; restart worker to retry recovery |
| `WORKER_INTERRUPTED` | diagnostic retained; explicitly retry source after checking cleanup |
| `WORKER_DISK_FULL` | increase storage or safely remove unreferenced artifacts |

Still unsupported, and not advertised as available: canary/rolling releases,
horizontal worker pools, runtime autoscaling, GitHub connections/webhooks/CD,
custom Dockerfiles, yarn/pnpm, binary source uploads, runtime outbound services,
persistent volumes, migration/backup execution, automatic Maintenance Agent
remediation, multi-region routing, apex-domain mapping, primary-domain redirects,
DNS write adapters beyond Cloudflare, domain transfer, and complete usage billing.
These require genuine provider/ownership contracts and live testing, not dashboard
placeholders. The capabilities endpoint reports these limitations.
