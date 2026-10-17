# Prompt-to-production pipeline (Bolt-supervised)

One request goes through ten stages. Bolt reviews each one before anything that depends on it starts.

```
intake → blueprint → backend ‖ frontend → integration → testing/readiness → deployment
       → Maintenance IO → SEO → final verification (delivery report)
```

The API is `/api/v1/app/boss` (no dedicated UI page; SEO fixes are started from Maintenance IO → SEO).

## Where it lives

| File | Role |
|---|---|
| `app/agents/boss/workflow.py` | The orchestrator: run state machine, specialist dispatch, release, Maintenance IO / SEO / verification steps |
| `app/agents/boss/stages.py` | **Stage gates**: per-stage state machine, `StageSubmission` / `BoltDecision` contract, dependency rule, no self-approval, invalidation |
| `app/agents/boss/delivery.py` | `AgentHandoff` contracts, check → stage mapping, the **canonical project state**, the **delivery report** |
| `app/agents/boss/gate.py` | The evidence checks (contract, schema, scope/ownership, security, bundle pre-flight, …) |
| `app/agents/boss/specialists.py` | Blueprint / Backend / Frontend agents and their `AgentResult` |
| `app/maintenance/seo.py`, `seo_audit.py` | SEO module (static audits, schedules, findings, **send to Bolt**) |
| `app/maintenance/bolt.py`, `miso.py`, `tasks.py` | Miso → approval → Bolt task machine (now also for SEO fixes) |
| `app/models/pipeline.py` | `boss_runs`, `boss_artifacts`, `boss_messages`, **`boss_stage_gates`**, **`boss_reviews`** |

## Stage gates

**States:** `PENDING · IN_PROGRESS · SUBMITTED_FOR_REVIEW · CHANGES_REQUESTED · RETESTING · APPROVED · BLOCKED · FAILED · SKIPPED`

`SKIPPED` is only for optional stages nobody asked for (Maintenance IO, SEO), and the reason is recorded.

**Enforced in code (`stages.py`):**
- **Dependencies.** A stage can't go `IN_PROGRESS` until the stages it depends on are `APPROVED` or `SKIPPED`:
  - The blueprint gate holds back backend and frontend.
  - Integration is reviewed only after both backend and frontend are approved.
  - Deployment waits for testing.
- **No self-approval.** The submitter can never be the reviewer.
- **Approvals need evidence.** A `BoltDecision` of `APPROVED` with failed criteria or no evidence is rejected by validation. `CHANGES_REQUESTED` must list the fixes.
- **Invalidation.** When an approved stage changes again (for example, an integration fix sends the backend back to work), that stage re-opens as `RETESTING`. Every stage built on it returns to `PENDING`.
- **Retries are bounded** (`BOSS_MAX_RETRIES`). When they run out, the stage goes to `BLOCKED` with `next_owner = user`. Nothing is skipped silently.
- **Unavailable checks are never passes.** For example, TypeScript compilation shows as `not_run`.

**Records:**
- Every submission and decision is stored append-only in `boss_reviews` (passed and failed criteria, evidence, required fixes, next owner, retry count, next action).
- Every gate keeps its transition history in `boss_stage_gates`.
- State changes are also written to `audit_events`.

## Contracts

- **`AgentHandoff`** — what a specialist receives, validated before every dispatch:
  - objective, scope, context, dependencies
  - **allowed tools** (least privilege)
  - deliverables, acceptance criteria
  - Bolt's corrections, on a retry
- **`StageSubmission`** — the Bolt review contract:
  - project, run and stage
  - blueprint version
  - changed files, API and schema changes
  - tests (passed / failed / not run)
  - security, known limitations, acceptance criteria, proposed next stage
- **`BoltDecision`** — `decision`, `stage`, `passed_criteria`, `failed_criteria`, `evidence`, `required_fixes`, `next_owner`, `retry_count`, `next_action`.

**Ownership:**
- The quality gate's `backend_scope` and `frontend_scope` checks fail if an agent writes outside its lane: frontend files under `frontend/**`, backend files elsewhere.

## After release

| Stage | What happens | Approved when |
|---|---|---|
| Deployment | Release candidate on a private preview → health checks → **the user approves** → production → health checks; unhealthy → rollback | Production is live and healthy (evidence: deployment id, health checks, rollback reference) |
| Maintenance IO | The release hook registered the app; uptime / performance / deployment / SSL components run their **first real checks** | Registered and at least one component has run. Degraded components are reported in the evidence, not hidden |
| SEO | Only if requested: the initial static audit, and a schedule (dynamic SEO stays off otherwise). No automatic fixes | The audit succeeded and the schedule was created; findings are recommendations |
| Final verification | Production re-checked, Maintenance IO and SEO re-read from their sources, report built | Every mandatory stage approved and production healthy |

**Delivery report outcomes:**

| Outcome | Meaning |
|---|---|
| `DELIVERED` | Everything verified |
| `DELIVERED_WITH_ISSUES` | An optional stage failed, or monitoring is degraded |
| `NOT_VERIFIED` | A mandatory stage is open, or production is unhealthy |
| `PREVIEW_ONLY` | The user kept it on preview |

**Monitoring component setup states** (Maintenance IO API, `service.setup_state`):
- `not_configured`
- `awaiting_credentials`
- `configured_not_tested`
- `active` (only after a check passed)
- `degraded`
- `failed`
- `disabled`

## SEO fixes: Miso → approval → Bolt → verification

`POST /maintenance/projects/{p}/seo/findings/{f}/send-to-bolt`:
1. **Miso** builds a validated handoff from the finding: the evidence, cause, recommended fix, measurable success criteria and **risk**.
2. **Bolt** reproduces the issue by re-running the rule on the live page.
   - If it's already gone, the task is rejected.
   - "Not a code change" rules are also rejected: HTTPS/redirect hosting setup and server response time.
3. The **user** approves Bolt's approach.
4. Bolt implements it on a **preview**. The quality gate includes `seo_rule`, which re-runs the SEO check on the preview.
5. An **admin** publishes.
6. **Miso** re-runs the rule on the live site. If it's gone, the finding is resolved with "Verified on the live site after Bolt's fix". If not, a follow-up task with the new evidence goes back to Bolt.

**Risk levels:**
- **high** — indexing, robots, canonical-to-other-host / error canonical, HTTP errors, redirect chains, sitemap. An admin must send it and approve the approach.
- **medium** — the default.
- **low** — alt text, Open Graph, lang, lengths, headings, viewport.

**Read-only throughout:**
- Miso and Bolt only *read* through the `seo_check` crew tool.
- Nothing is applied automatically.
- The verification confirms the technical fix, never a ranking change.

## Implemented vs pending (against the master plan's phases)

| Phase | Status |
|---|---|
| 1 Audit | Done — the existing Boss workflow, gate, specialists, Deployer, Maintenance IO and SEO were reused, not duplicated |
| 2 Intake, blueprint, orchestration, state, handoffs | Done — intake gate, blueprint gate, `AgentHandoff`, `project_state()` |
| 3 Bolt quality gate per stage | Done — `stages.py` |
| 4 Deployer with verified state and rollback | Done (pre-existing, now gated and recorded) |
| 5 Maintenance IO registration and activation | Done — first checks and setup states |
| 6–7 Static and dynamic SEO | Done (previous change) and wired into the pipeline as an opt-in stage |
| 8 Miso → approval → Bolt → deploy → verify for SEO | Done |
| 9 Broader Optimization Engine and analytics integrations | **Pending** — no Google Search Console / analytics connection, and no frontend / API / cost optimisation engine yet |
| 10 End-to-end tests | Done offline (`tests/test_boss_stages.py`, `tests/test_seo.py`); the language models are scripted in tests |

**Known limits, stated honestly in the report:**
- The generated backend (TypeScript / Express / Prisma) is checked but not hosted by this server's Deployer, which serves static sites.
- No database is provisioned.
- TypeScript isn't compiled here.
- There's no separate workspace model; `workspace_id` is the user.
- Low-risk SEO auto-fixes aren't implemented. Every fix needs approval.
