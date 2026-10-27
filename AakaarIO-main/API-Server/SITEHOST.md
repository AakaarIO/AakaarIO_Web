# Site Host — the Deployer.io engine

The Deployer.io page (`UI-Server/app/deployer`) is the control panel. This
engine (`API-Server/app/sitehost`) does the work. Every button on the page
calls one of the routes below. Nothing on the page is simulated.

## Architecture

```
Deployer.io UI ── lib/sitehost.js ──▶ Control plane (FastAPI, /api/v1/app/sitehost)
                                      │  auth (owner-scoped), validation, rate limits,
                                      │  quotas, idempotency, audit trail
                                      ▼
                         Database (SQLModel: SQLite now, Postgres-ready)
                         deployments · logs · targets · domains · settings ·
                         env vars (encrypted) · provider accounts · git links ·
                         health checks · usage
                                      │  durable queue = deployment rows + leases
                                      ▼
            Worker(s): `python -m app.sitehost.worker`  (or API threads, inline mode)
            validate → secret scan → build → package (immutable, checksummed)
            → verify through real routing → atomic activation → prune
                                      │
                                      ▼
            Hosting: SitesMiddleware — <slug>.<sites domain>, <dep8>.<slug>… (pinned
            releases) and verified custom domains; HTTPS via Caddy on-demand TLS
                                      │
            Operations: health monitor, usage metering, quotas, alerts → Activity
            Providers: Cloudflare DNS API, GitHub (repos, branches, webhooks)
```

| Module | Responsibility |
|---|---|
| `api.py` | HTTP API, error shape `{error: {code, message}}`, upload limits, startup wiring |
| `engine.py` | Orchestrator: state machine, pipeline, rollback, history, activity |
| `models.py` | Tables and the legal state transitions; additive `migrate()` |
| `worker.py` | Durable lease worker: claim, heartbeat, reap, graceful shutdown |
| `detect.py`, `build.py` | Framework and package-manager detection; builds in a scrubbed environment |
| `projectcfg.py` | Build settings; environment variables and secrets (build-time, redacted, leak check) |
| `vault.py` | Encryption at rest (Fernet, HKDF key from `SITEHOST_SECRETS_KEY`) |
| `sites.py` | Serving releases by host name; usage counting |
| `domains.py` | Custom domains: verification (TXT), routing (CNAME / A / ALIAS), domain search |
| `providers.py` | Connected accounts; Cloudflare DNS automation |
| `gitdeploy.py` | GitHub: fetch exact commits safely, links, signed push webhooks |
| `monitor.py` | Health checks, uptime, alerts, usage, quotas |

## Running it

**One machine, default.** The API runs jobs on threads:

```
SITEHOST_WORKER=inline            # default
python main.py
```

**Separate workers.** The API only queues jobs; workers build. Run as many
workers as you like against the same database:

```
SITEHOST_WORKER=external
python main.py                                        # API
python -m app.sitehost.worker --concurrency 2         # worker(s); also runs health checks
```

How the queue works:
- **Claiming:** a worker claims a job with an atomic `UPDATE … WHERE lease is free`, so a job is never taken twice.
- **One release per environment:** an environment never runs two releases at once.
- **Heartbeats:** a worker renews its leases every 20 seconds (a third of the 60-second lease).
- **Reaping a dead worker:**
  - a job that hadn't started is retried, up to 3 attempts;
  - a job that was building is marked failed with `WORKER_LOST`; the live site was never touched;
  - an interrupted rollback goes back to its previous state.
- **Shutting down:** Ctrl+C stops the worker claiming new jobs, and it finishes the jobs it holds before exiting.

**Production checklist** (`.env`):

```
SITEHOST_SECRETS_KEY=<long random string — keep it; changing it orphans stored secrets>
SITEHOST_SITES_DOMAIN=<a separate registrable domain for sites, e.g. aakaarsites.app>
SITEHOST_SITES_SCHEME=https
SITEHOST_SITES_PORT=
SITEHOST_PUBLIC_IP=<server IP, for apex custom domains>
SITEHOST_TLS=on-demand
SITEHOST_WORKER=external
DATABASE_URI=postgresql://…        # SQLite is fine for one machine, Postgres for several
```

Put Caddy in front. It issues a certificate only for domains that this API
confirms are verified:

```
{
  on_demand_tls { ask http://127.0.0.1:8000/api/v1/app/sitehost/domains/tls-ask }
}
https:// {
  tls { on_demand }
  reverse_proxy 127.0.0.1:8000
}
```

## API (all routes need sign-in and only touch the caller's own data, except where noted)

| Area | Routes |
|---|---|
| Deploy | `POST /deployments` · `GET /deployments/{id}` · `GET …/logs?after=` · `POST …/cancel` · `POST …/rollback` · `POST /analyze` |
| Projects | `GET /projects` · `GET /projects/{id}/deployments` · `GET /projects/{id}/targets` |
| Build | `GET/PUT /projects/{id}/settings` |
| Environment | `GET/PUT /projects/{id}/env` · `DELETE /projects/{id}/env/{var}` |
| Domains | `GET/POST /projects/{id}/domains` · `POST /domains/{id}/check` · `DELETE /domains/{id}` · `POST /domains/{id}/auto-dns` · `GET /domains/search?q=` · `GET /domains/tls-ask` *(no auth)* |
| Accounts | `GET/POST /providers` · `DELETE /providers/{id}` |
| Git | `GET/PUT/DELETE /projects/{id}/git` · `POST /projects/{id}/git/deploy` · `GET /git/branches?repo=` · `POST /hooks/github/{link}` *(HMAC-signed, no auth)* |
| Operations | `GET /projects/{id}/health` · `POST …/health/check` · `GET /usage` · `GET /projects/{id}/activity` · `GET /capabilities` |

## Audit against the deployment-platform plan

Status: ✅ done and tested · 🟡 partial (what's missing is noted) · ⛔ not possible on this server yet.

### Project & deployment management
| | Item | Status |
|---|---|---|
| ✅ | Create and connect applications | Projects are created on first deploy or with **+** / **Import**, and listed per owner |
| ✅ | Deploy from AakaarIO projects or Git repositories | Canvas, Code, folder, .zip, GitHub; a linked repo deploys server-side |
| 🟡 | Frontend, backend and full-stack | Frontend (static and static exports) ✅. Backend and full-stack need the container runtime ⛔ |
| ✅ | Branch, commit, environment, build configuration | Branch or commit picker, preview / staging / production, build settings |
| ✅ | Deployment history, status, errors | Per environment, with exact error codes and logs |

### Build engine
| | Item | Status |
|---|---|---|
| ✅ | Detect frameworks and package managers | Vite, CRA, Next export, Astro, plain HTML…; npm / pnpm / yarn |
| 🟡 | Install and build in **isolated** workers | Separate worker processes with a scrubbed environment ✅. Container isolation ⛔ (Docker isn't installed), so builds stay off unless `SITEHOST_ALLOW_LOCAL_BUILDS=true` |
| ✅ | Build / start commands, output directories | `PUT /projects/{id}/settings` (argv only, no shell, allow-listed tools) |
| ✅ | Live build logs | Streamed by cursor; secrets redacted |
| 🟡 | Versioned artifacts, build caches | Immutable checksummed releases ✅; per-package-manager cache folder ✅; object storage (S3) — next |

### Hosting & runtime
| | Item | Status |
|---|---|---|
| 🟡 | Static hosting with CDN | Static hosting with correct caching headers ✅; a CDN in front is an infrastructure choice (Cloudflare proxy works) |
| ⛔ | Server-side frontend hosting | Needs the container runtime |
| ⛔ | Backend services in containers | Needs Docker |
| ⛔ | Full-stack service networking | Needs Docker |
| 🟡 | Limits, restarts, health checks, scaling | Health checks ✅, quotas ✅, several workers ✅; container limits and restarts need the runtime |

### Domains & DNS
| | Item | Status |
|---|---|---|
| ✅ | Default application URLs | `<slug>.<sites domain>` plus a pinned URL per release |
| ✅ | Custom apex and subdomains | CNAME, A, ALIAS / flattening |
| 🟡 | Cloudflare, Route 53, others | Cloudflare automation ✅ (exact-name records only, conflicts reported). Route 53 next (needs the AWS SDK) |
| ✅ | Manual DNS for any provider | Exact records with copy buttons and links to each registrar's DNS page |
| ✅ | Verification, routing, HTTPS issue and renewal | TXT ownership; automatic re-checks; certificates issued and renewed by Caddy on-demand TLS |

### Production operations
| | Item | Status |
|---|---|---|
| ✅ | Environment variables and encrypted secrets | Per environment; encrypted at rest; masked; redacted from logs; a deploy is stopped if a secret leaks into public files |
| 🟡 | Real-time build and runtime logs | Build logs ✅; runtime logs belong to the container runtime |
| ✅ | Availability and resource monitoring | Uptime and response time per environment; usage (deploys, build minutes, storage, requests, bytes) |
| ✅ | Git-triggered deployments and previews | Signed GitHub webhooks: production branch → production, other branches → preview; redeliveries are idempotent |
| 🟡 | Rollback, release verification, alerts, audit history | Rollback ✅, verification ✅, audit trail ✅, down / up alerts in Activity ✅; email / Slack delivery — next |

### Production-readiness requirements
- **Isolation:** owner scoping on every route; one user's data is invisible to another (tested); sites are served on their own origins. Build isolation is partial (see Build engine).
- **Reliability:** the durable lease queue survives worker restarts; duplicate requests are safe (idempotency keys); failed jobs are retried or marked clearly.
- **Safe releases:** a release is verified through real routing before it goes live; a failed deploy never replaces production (tested, including Git deploys).
- **Security:** input validation; no shell in build commands; upload, file and archive limits; secret scanning; encrypted credentials; signed webhooks; DNS changes limited to exact names.
- **Observability:** distinct error codes for build, verification, DNS, provider and Git problems; health checks; audit trail.
- **Cost controls:** deployments per day and storage quotas; usage per project.
- **Recovery:** release history, one-click rollback, immutable artifacts.
- **Provider resilience:** timeouts, rate-limit and authorisation errors reported clearly; nothing is half-changed on failure.

### What comes next (in order)
1. **Container runtime (Phase 2):** Docker on the build and run hosts → isolated builds by default, SSR, backends, full-stack.
2. **Object storage** for artifacts (S3-compatible), so several hosts can serve the same releases.
3. **Route 53 adapter**, and email / Slack delivery for the alerts already recorded.
4. **Load tests** of the API, queue and workers; backup and restore drills.

## Tests

`pytest tests/test_sitehost.py` runs 199 tests, offline: no cloud, and Cloudflare and GitHub replaced by fakes.
An end-to-end check with the real browser client against a real server and a
real worker process passed, including real GitHub deploys and live domain
search with live prices.
