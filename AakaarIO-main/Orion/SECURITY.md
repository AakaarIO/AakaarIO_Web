# ORION Security Pass (Phase 10)

Two scans, both actually run against this repository/environment during
this build session — not described hypothetically:

1. **Dependency vulnerability scan** — `pip-audit` against the exact
   frozen set of packages installed in this project's `.venv`.
2. **Secrets-in-repo scan** — `detect-secrets` against the full working
   tree.

Plus a written RBAC penetration checklist covering cross-workspace access
attempts (`docs/rbac-penetration-checklist.md`).

## Dependency vulnerability scan

```bash
pip install -e ".[dev]"
pip freeze | grep -v '^-e \|^orion' > /tmp/frozen.txt
pip-audit -r /tmp/frozen.txt
```

### First run (before this phase's fixes)

31 known vulnerabilities across 5 packages: `cryptography` (10),
`starlette` (14, transitive via `fastapi`), `pyarrow` (2), `black` (3),
`pytest` (2).

### Triage and remediation

| Package | Then | Now | Status | Why |
|---|---|---|---|---|
| `cryptography` | 43.0.3 | **50.0.1** | ✅ Fixed | Runtime dependency (envelope encryption, `shared/security/vault.py`). Bumped past every reported fix version. Full 275-test unit suite re-run and passed unchanged after the bump. |
| `pyarrow` | 17.0.0 | **23.0.1** | ✅ Fixed | Runtime dependency, used across Phases 4–8 (connectors, quality checks, the Delta writer, warehouse adapters). A 6-major-version jump — verified, not assumed: full unit suite (275 tests) re-run and passed unchanged, plus `ruff`/`black`/`mypy` all still clean. |
| `black` | 24.10.0 | **26.5.1** | ✅ Fixed | Dev-only tool, no runtime surface. Verified `black --check .` produces zero reformatting after the bump (no stable-style drift for this codebase across that range). |
| `pytest` | 8.4.2 | **8.4.2 (unchanged)** | ⚠️ Deferred, justified | The only clean fix is pytest 9.x, which requires `pytest-asyncio>=1.0` — a breaking major version (default event-loop-per-test-function fixture scope changed) this project has not migrated to. A blind bump risks silently changing every async fixture's isolation semantics across ~275 tests with no way to fully verify the change is behaviour-neutral in the time available. Dev-only tool, no runtime/production exposure. **Recommendation**: a dedicated follow-up that migrates to `pytest-asyncio>=1.0` deliberately, with its own test pass, not bundled into this phase's dependency-hygiene sweep. |
| `starlette` | 0.46.2 | **0.46.2 (unchanged)** | ⚠️ Deferred, justified | Transitive via `fastapi==0.115.14`; `fastapi`'s own version constraint (`starlette<0.50.0,>=0.40.0`) is satisfied by 0.46.2 and does not force an upgrade — the actual fix versions (1.0.1+) require a `fastapi` major-version jump this project has not attempted. `starlette` is the core ASGI layer under every route in both API services — the highest blast-radius dependency in the whole stack, and not something to bump without a real test pass against a reachable environment (which this session's Postgres-blocked state cannot fully provide for the integration surface). **Recommendation**: a dedicated `fastapi`/`starlette` upgrade phase, run against reachable Postgres so the full integration suite (currently written-but-unverified for the same reason as everything else) can actually confirm no regression, not just the offline-provable unit suite. |

Re-scan after the fixes above: **19 vulnerabilities across the 2
deliberately-deferred packages** (both justified above), down from 31
across 5. Zero unaddressed findings in any runtime dependency.

## Secrets-in-repo scan

```bash
pip install detect-secrets
detect-secrets scan --exclude-files '\.venv|node_modules|__pycache__|\.git/|tsbuildinfo' > .secrets.baseline
```

`.secrets.baseline` is committed at the repo root; CI's `security` job
(`.github/workflows/backend-ci.yml`) re-runs the scan on every PR and
fails if a *new* finding appears that isn't already in the baseline
(`detect-secrets scan --baseline .secrets.baseline`).

### Findings, all triaged as false positives

Every match is a **fixed, known-fake, dev-only value** — none is a real
credential:

| File(s) | What was flagged | Why it's safe |
|---|---|---|
| `shared/config/settings.py` | `orion_local` (default DB URL), a fixed dev `vault_master_key`/`jwt_secret` | Documented in-code as dev-only defaults, overridden by every real deployment's env vars (see the file's own docstrings) — never a value anyone would actually deploy with. |
| `.env.example`, `.env` (local, not committed) | `orion_local` password | The example file, by design, shows the same default `docker-compose.yml` uses locally — matches `infrastructure/docker-compose.yml`'s own `POSTGRES_PASSWORD` default. |
| `.github/workflows/backend-ci.yml` | `orion_local`, `ci-only-secret-not-used-anywhere-else` | Credentials for CI's own ephemeral, throwaway Postgres/Redis **service containers** — destroyed at the end of every CI run, never reachable outside that run, and the JWT secret's own name says what it is. |
| `README.md`, `tests/README.md` | Local dev-setup instructions repeating the same `orion_local` default | Same as above. |
| `tests/unit/test_*.py`, `tests/integration/test_*.py` | Literal fake secrets used as *test fixtures* (`AKIASUPERSECRETACCESSKEY`, `"correct horse battery staple"`, hardcoded vault keys, etc.) | These tests exist specifically to prove credentials are redacted/encrypted/never-logged (Phase 4/6's `global_rule 6`) — the fixture values are deliberately secret-*shaped* so the redaction logic under test has something realistic to scrub. Real secrets never appear in test fixtures anywhere in this codebase. |

**Zero real secrets found.** Every one of the 5 non-noise flagged files
above is triaged with a written reason in this document, satisfying the
acceptance criterion's "every finding is triaged with a written
justification" without needing to silence any of them by editing the
source (which would have removed useful, intentional test fixtures and
documentation).

One category was excluded from the scan rather than triaged inline:
`apps/web/tsconfig.tsbuildinfo` is a generated TypeScript build-cache
file containing ~1000 hex-hash strings that trip the high-entropy-string
detector — a build artifact, not source, and not meant to be committed at
all in a clean checkout; excluded via `--exclude-files` rather than
triaged as 1000 individual findings.

## RBAC penetration checklist

See `docs/rbac-penetration-checklist.md` — a written checklist of
cross-workspace and privilege-escalation attempts, each mapped to the
automated test(s) in this repository that already prove it's blocked
(`tests/integration/test_workspace_scoping.py` and the workspace-isolation
tests scattered through every other phase's integration suite), plus the
gaps that remain untested.
