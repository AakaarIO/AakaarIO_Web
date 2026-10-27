# Aakaario Agent Pipeline

## Deployment engine update

The explicit deployment API and separate worker are now implemented in
`app/deployer/` and `app/api/deployments.py`; see `../docs/deployer.md` for the
architecture, security model, provider setup and remaining limitations.
The older phase notes below describe the generation pipeline. Its automatic
Agent 4 stage remains disabled: generation uses a placeholder owner and must not
publish applications without the authenticated ownership contract. Authorized
clients use `/api/v1/app/deployer`; readiness comes from the provider heartbeat.

Four agents are wired and working. The Deploy Agent (Agent 4) is deliberately
out of scope for this phase.

```
              ┌──────────────────────────────────────────┐
              │  Agent 0 — BOSS (generates no code)      │
              │  decompose · dispatch · review · retry   │
              │  approve · escalate · audit              │
              └───────────────┬──────────────────────────┘
                              │
                    ┌─────────▼──────────┐
                    │ Agent 1 — BLUEPRINT│  system specification
                    └─────────┬──────────┘
                              │  4 checks must pass
                   ┌──────────┴──────────┐
                   ▼                     ▼        (parallel)
        ┌────────────────────┐ ┌────────────────────┐
        │ Agent 2 — BACKEND  │ │ Agent 3 — FRONTEND │
        │ Express + Prisma   │ │ React + Tailwind   │
        └────────────────────┘ └────────────────────┘
                   │                     │
                   └──────────┬──────────┘
                              ▼
                    Agent 4 — DEPLOY   ← DISABLED this phase
```

## Status

| # | Agent | Module | State |
| :--- | :--- | :--- | :--- |
| 0 | Boss | `app/agents/boss/` | ✅ decomposer, dispatcher, state machine, feedback, escalation, audit |
| 1 | Blueprint | `app/agents/blueprint/` | ✅ 6 sub-modules + 4 pre-gate checks |
| 2 | Backend | `app/core/backend_gen/` | ✅ wired to Boss via `_backend_runner` |
| 3 | Frontend | `app/core/frontend_gen/` | ✅ wired to Boss + Apple/xAI theming |
| 4 | Deploy | — | ⛔ out of scope (`INCLUDE_DEPLOY = False`) |

## Endpoints

| Method | Path | What |
| :--- | :--- | :--- |
| POST | `/api/v1/app/agents/pipeline` | Boss runs 1 → (2 ‖ 3) |
| POST | `/api/v1/app/agents/blueprint` | Agent 1 alone |
| GET | `/api/v1/app/agents/status` | Which agents are wired |
| GET | `/api/v1/app/agents/tasks/{id}` | Task state + full audit trail |
| POST | `/api/v1/app/design/generate-ui/jsx` | Frontend agent (`theme`: light\|dark) |
| POST | `/api/v1/app/backend/generate` | Backend agent |
| POST | `/api/v1/app/generate-full` | Frontend + backend together |

## Agent 1 — Blueprint

Six sub-modules, chained by `agent.py`:

| Task | Module | Tier | Does |
| :--- | :--- | :--- | :--- |
| BP-T01 | `intent_classifier.py` | cheap | Requirement → one of 10 `SystemType`s. Cached 24h on an input hash. Confidence < 0.6 → `OTHER` + warning, never raises. |
| BP-T02 | `entity_extractor.py` | mid | Entities + attributes. Injects implied entities (`User`, `Transaction`) and per-`SystemType` seed templates. |
| BP-T03 | `relationship_mapper.py` | cheap | Cardinality. Auto-creates bridge entities for N:M. **Raises `RelationshipError` on a circular cascade-delete chain.** Drops dangling FK targets. |
| BP-T04 | `api_planner.py` | — | Deterministic. CRUD per entity + the 4 auth routes (never trimmed) + nested routes. Enforces `max_api_endpoints`, dropping nested routes first. |
| BP-T05 | `schema_planner.py` | — | Deterministic. Tables with UUID `id`, `created_at`, `updated_at`. FK on the child for 1:N; junction table for N:M. |
| BP-T06 | `blueprint_builder.py` | — | Assembles + **validates against `BlueprintJSON`** (hard gate), derives `auth_model` from endpoint flags, writes the artifact. |

`blueprint.json` is the single source of truth every downstream agent consumes.

### The 4 pre-gate checks (BP-T08)

`app/agents/boss/blueprint_checks.py`. All four always run and are audited, even
when an earlier one fails.

| Check | Severity | Catches |
| :--- | :--- | :--- |
| Completeness | ADVISORY | Nouns in the request with no matching entity |
| Consistency | **BLOCKING** | Orphaned FKs, duplicate handler names, duplicate tables |
| Feasibility | ADVISORY | Over plan limits (trims, does not block) |
| FormatValidity | **BLOCKING** | Any Pydantic violation on the assembled blueprint |

## Agent 0 — Boss

| Task | Module | Guarantees |
| :--- | :--- | :--- |
| BA-T01 | `task_decomposer.py` | 3 tasks (4 with deploy), all `PENDING`, `retry_count=0`, SHA-256 `payload_hash`. Agent 1 has no deps; 2 and 3 depend on 1. |
| BA-T02 | `agent_dispatcher.py` | Per-agent queues, 180s watchdog, 200s hard expiry, `dispatch_parallel` for 2 ‖ 3. Celery when a broker is up, in-process otherwise. |
| BA-T03 | `state_machine.py` | The only mutator. Explicit transition map; invalid moves raise `TaskTransitionError`. Per-task locking — concurrent transitions yield exactly one winner. `retry_count` increments on `FAILED → PENDING`. |
| BA-T04 | `services/audit_service.py` | Append-only. A **DB trigger** rejects UPDATE/DELETE on `audit_events` — it cannot be bypassed from app code. |
| BA-T05 | `feedback_composer.py` | Only BLOCKING failures enter the payload. Every failure carries a specific `fix_instruction` — never "fix the errors". |
| BA-T06 | `escalation_handler.py` | 3rd consecutive failure → `ESCALATED` (terminal, no 4th silent retry). Ticket carries **all** attempts. |

### Task state machine

```
PENDING ──> PROCESSING ──> SUBMITTED ──> REVIEWING ──┬─> APPROVED   (terminal)
   ▲             │                           │       └─> ESCALATED  (terminal)
   │             └─────────> FAILED <────────┘
   └── requeue (retry_count += 1, max 3) ──┘
```

## Agent 3 — Frontend theming

The frontend agent takes a `theme` and injects the matching brand design system
ahead of the niche layout guidelines:

| `theme` | Brand | File |
| :--- | :--- | :--- |
| `light` *(default)* | Apple | `app/core/frontend_gen/design_systems/apple-light.md` |
| `dark` | xAI | `app/core/frontend_gen/design_systems/xai-dark.md` |

**Precedence (Rule 13):** the design system defines all colour, typography,
radius and spacing. The niche guidelines contribute layout and structure only.
Where a niche guide names a colour (`#3B82F6`, `#F97316`), the model is told to
ignore it and use the brand token instead. Without this the two blocks
contradict each other — see `design_systems/README.md`.

## LLM access

**Every** LLM call goes through `app/core/llm/provider.py`. No agent or
sub-module calls the Gemini SDK directly. The provider owns model tiering
(cheap/mid/premium), the pre-dispatch token guard, exponential backoff, JSON
extraction with a strict re-prompt on failure, and per-agent cost tracking.
`gemini_client.call_gemini` is a thin adapter over it, so the existing
generators are covered too.

## Prompt injection defence

`app/utils/prompt_safety.py`. User text is untrusted: it is sanitised (control
chars stripped, boundary markers escaped, truncated at 4000 chars), wrapped in
`[USER_INPUT_START]…[USER_INPUT_END]`, and every agent system prompt carries a
fixed instruction to treat that span as data only. Suspicious phrasing is
**flagged to the audit trail, never blocked** — a false positive must not break
a legitimate generation.

## Running the tests

```bash
cd API-Server
python3 tests/test_blueprint_units.py    # cycles, budgets, 20 adversarial inputs
python3 tests/test_blueprint_agent.py    # 10 system types end-to-end
python3 tests/test_boss_pipeline.py      # decompose → dispatch → retry → escalate
python3 tests/test_frontend_agent.py     # theme tokens reach the prompt
```

These stub the LLM, so they need **no API key** and make no network calls.

For a real end-to-end run against Gemini:

```bash
cp .env.example .env      # add your GEMINI_API_KEY
python3 tests/live_check.py
```

## Known gaps

- Agent 4 (Deploy) is not built. `INCLUDE_DEPLOY = False` in `task_decomposer.py`.
- Only 4 of the eventual 8 quality-gate checks exist — the blueprint slice.
  Checks 1–8 (schema consistency, API completeness, frontend wiring, `tsc`,
  security baseline, ESLint, container build, runtime health) arrive with their
  respective agents.
- The Boss reviews the Blueprint stage. Backend and Frontend outputs are
  dispatched and collected but not yet gated — that needs checks 1–6.
- Celery workers are not deployed; without a broker the dispatcher runs agents
  in-process, which is correct for development but single-node.
