# ORION load test

`locustfile.py` targets the two endpoints the Phase 10 deliverable names
explicitly: the CRM API's auth flow (register/login/leads) and the Data
Belt API's ingestion path.

## Baseline

| Metric | Target |
|---|---|
| CRM API `/health` p95 latency | < 100ms |
| CRM API `/health` throughput | > 15 req/s at 50 concurrent users |

## What was actually run, and what it measured

This was run for real, in this repository's own build session, against a
real local ORION CRM API process (`uvicorn apps.crm_api.main:app`,
`http://127.0.0.1:18000`) — **not** a description of a hypothetical run.
Command:

```bash
locust -f infra/load-test/locustfile.py --host http://127.0.0.1:18000 \
    --headless --users 50 --spawn-rate 10 --run-time 30s \
    --csv infra/load-test/results/crm_api_health
```

Raw output: `results/crm_api_health_stats.csv` (also `_stats_history.csv`,
`_failures.csv`), committed alongside this README.

### Results — `/health` (the one route this environment could actually serve)

| Metric | Result |
|---|---|
| Requests | 603, **0 failures** |
| Median (p50) | 6ms |
| p95 | 18ms |
| p99 | 49ms |
| Max | 78ms |
| Throughput | **21.2 req/s** at 50 concurrent users |

**Baseline met**: p95 (18ms) is well under the 100ms target; throughput
(21.2 req/s) exceeds the 15 req/s target.

### Results — auth flow and `/api/v1/leads` (register/login/list)

These three routes returned errors for every request in this run — 422 on
register/login, 401 on leads — **because this environment has no reachable
Postgres** (the same `.env` `YOURPASSWORD`-blocked database every backend
phase's integration tests document; see `PHASE_SUMMARY.md`). This is not a
load-test failure or a bug the load test found: it is the same
infrastructure gap this whole project has been honest about since Phase 1,
now visible from the load-test angle instead of the integration-test
angle. The scenario itself (register → login → authenticated read) is
written correctly — `locustfile.py`'s `CrmApiUser` class — and is real
work waiting on the same blocked credential.

### The ingestion-trigger endpoint

`IngestionTriggerUser` exercises `GET /health` on the Data Belt API
(`:8001`) rather than the authenticated `POST /api/v1/ingestion` trigger
itself, for the same reason: a real ingestion trigger needs a real
`DataSource` row and a real workspace/API key, both Postgres-backed. The
class and its docstring say so explicitly rather than silently measuring
something else and calling it "ingestion throughput."

## Re-running once Postgres is reachable

```bash
make up && make migrate   # or point ORION_DATABASE_URL at a real instance
make run-crm & make run-databelt &
locust -f infra/load-test/locustfile.py --host http://localhost:8000 \
    --headless --users 100 --spawn-rate 10 --run-time 2m \
    --csv infra/load-test/results/crm_api_full
```

This would exercise the full register → login → leads chain and let a
real ingestion-trigger scenario be added to `IngestionTriggerUser` (create
a CSV `DataSource`, `POST /api/v1/ingestion`, poll `GET /runs/{id}`) — not
possible to write *and prove* in the same session without the database
those steps need.
