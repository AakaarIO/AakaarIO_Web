# Boss Agent (Bolt) — workflow

The Boss is **Bolt** — the same agent who, in Maintenance.io, takes Remy's findings, fixes live apps and is the quality gate.

The Boss (Agent 0) takes one request end to end. It plans, delegates, checks and releases, but generates no code itself. It is a durable state machine (`boss_runs`), not one long LLM conversation.

- **Code:** `app/agents/boss/workflow.py` (engine), `specialists.py` (agents + result contract), `gate.py` (quality gate), `api.py` (`/api/v1/app/boss`).
- **UI:** no separate page. Bolt is the Boss Agent; the workflow is driven through the API.
- **Tests:** `tests/test_boss_workflow.py` — 9 tests, offline.
  - Scripted: the language models.
  - Real: the gate, Site Host deployments, health probes, rollback and Maintenance IO.

```
RECEIVED ─ understand (too vague → BLOCKED, ask the user)
PLANNING ─ Blueprint agent → its 4 checks → retry with feedback → task graph + acceptance criteria
EXECUTING ─ Backend ‖ Frontend (only the responsible agents on a retry) → AgentResult + files
VALIDATING ─ Boss quality gate on the actual files
   fail → RETRYING: targeted feedback to the RESPONSIBLE agent (budget: BOSS_MAX_RETRIES) → else BLOCKED + escalation ticket
   pass → APPROVED: release candidate authorised
DEPLOYING ─ Deployer builds the candidate on PREVIEW + health checks
   unhealthy → feedback to the frontend agent (budget) · healthy → AWAITING_RELEASE (your approval; BOSS_AUTO_PROMOTE skips it)
DEPLOYING ─ production + health checks → MONITORING · unhealthy → ROLLING_BACK to the previous release → FAILED (diagnosis)
MONITORING ─ Maintenance IO registered by the release hook; first check recorded → COMPLETED
```

**Responsibility routing.** Every gate check names the agent responsible for a failure.
- Example: a UI that calls an endpoint the contract has but the backend never implemented. That fix goes to the **Backend** agent, not the Frontend.
- Only the responsible agents are re-run.

**Agent result contract.** Each agent returns an `AgentResult` with these fields:
- `taskId`, `agent`, `status`, `summary`
- `changedFiles`
- `tests` (`passed`, `failed`, `not_run`)
- `dependencies`, `knownIssues`, `needsBossReview`

Test counts come from checks actually run on the output, never from the model's own claims.

**Honesty rules.**
- A check that didn't run is reported as "not run". For example, the TypeScript compile: there is no toolchain on this server.
- "Deployed" is only reported after the Deployer confirmed the release live and healthy.

**Permissions.**
- The Deployer (Site Host) is the only path to production.
- Production needs the user's recorded approval, or the operator's `BOSS_AUTO_PROMOTE` policy.

**Limitations.**
- The generated backend (TypeScript / Express / Prisma) is checked but not hosted: this server's Deployer serves static sites. The frontend is released as a static React bundle.

**Settings** (`.env`):
- `BOSS_MAX_RETRIES` (default `3`): attempts per agent before the run is blocked.
- `BOSS_AUTO_PROMOTE` (default off): release a healthy candidate to production without asking.
- `BOSS_DEPLOY_TIMEOUT_S` (default `600`): how long to wait for a deployment to go live.
