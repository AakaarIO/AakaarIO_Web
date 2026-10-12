# Deployer verification report

Verified on 11 October 2026 in the `Aakaar.Io-main` checkout on Windows.

| Check | Result |
| --- | --- |
| `python tests/test_deployer.py` | **38 tests passed**, final run 20.811 seconds |
| Ruff F checks on `app/deployer`, deployment API and tests | Passed |
| Python compile check on deployer and deployment API | Passed |
| `uv lock --check` | Passed; 62 packages resolved |
| ESLint on the new deployment page and API client | Passed; repository's existing module-type warning remains |
| Next.js production build | Passed; `/deployments` generated with the other 17 routes |
| Full FastAPI startup in a temporary SQLite database | Passed; health 200, unauthenticated deployment request 401 |
| Desktop/mobile Playwright smoke test | Passed against real deployment API routes using a separate temporary database |
| Git whitespace check on changed tracked integration files | Passed with Windows CRLF recognized (`core.whitespace=cr-at-eol`) |

The browser smoke test used a locally signed test principal, a temporary database,
and local ports 8092/8093. It exercised application creation, source-folder input,
deployment enqueueing, status polling, secret save/masking, custom-domain
registration, verification enqueueing, cancellation confirmation, Escape dismissal
of the native confirmation dialog, and desktop/mobile horizontal overflow. No
browser exceptions occurred. No customer database or credential was used.

The backend suite covers:

- State ordering and final verification gates; static, Node, Vite, Next.js and
  Python planning; service-root selection; Next.js static export; missing
  lockfiles; build/provider/readiness failures.
- Idempotency and mismatched-key conflicts; request-size and source-path limits;
  required variables; encryption, redaction and validation error privacy.
- Missing/forged authentication and cross-account resource access.
- Queued/in-flight cancellation and the activation cancellation boundary.
- Interrupted-worker recovery, failed activation restoration, and unrecoverable
  restoration blocking further success.
- Committed-release acknowledgement failure without reverting a successful
  release; retirement and rollback; promotion with production-secret snapshots;
  preserving a promoted artifact when its source preview expires.
- Failed DNS ownership and TLS verification; private-address/DNS-rebinding
  rejection; runtime crash observations; keeping the host firewall on failed
  network cleanup.
- Append-only audits, resource quotas, sandbox arguments, and rejecting unsupported
  strategies/migration commands.
- Per-application build settings; staged domain removal; Cloudflare credential
  encryption, zone discovery, explicit DNS-plan authorization, and refusal to
  overwrite conflicting third-party records.

**Provider boundary:** backend lifecycle tests inject `FakeProvider` from the test
file. That provider is not registered by the application. Browser tests enqueue
real durable jobs but do not execute them. These checks do **not** prove that a
Docker build, gVisor network policy, package proxy, scanner, real PostgreSQL
deployment, public ingress, ACME issuance or production rollback works on an
actual deployment host.

Docker is not installed on this workstation. No infrastructure was provisioned,
no public deployment was reported live, and the real API `.env` was not modified.
Follow the [installation and live acceptance runbook](deployer.md) to close that
production gate. Live failure-injection, load/capacity testing and backup restoration
remain unperformed. Remaining feature scope is explicitly listed in that runbook.
