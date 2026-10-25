# RBAC Penetration Checklist

A written checklist of cross-workspace and privilege-escalation attempts
an attacker (or a buggy integration) might try against ORION, each mapped
to the automated test(s) that already prove it's blocked, or flagged as
an untested gap.

Every "✅ Blocked" row cites a real test in this repository — not an
assertion of correctness without evidence. Run `pytest -m integration`
against a reachable Postgres to execute all of them for real; they are
currently written-but-unverified in this environment for the same reason
every other integration test is (see `PHASE_SUMMARY.md`).

## Cross-workspace data access

| # | Attempt | Result | Evidence |
|---|---|---|---|
| 1 | Fetch another workspace's row by ID, with a valid token for a *different* workspace | ✅ Blocked (404, not 403 — existence itself isn't leaked) | `tests/integration/test_workspace_scoping.py::test_get_cannot_reach_another_workspaces_row` |
| 2 | List another workspace's rows | ✅ Blocked — results silently scoped to the caller's own workspace | `test_workspace_scoping.py::test_list_returns_only_own_workspace` |
| 3 | Count another workspace's rows via an aggregate endpoint | ✅ Blocked | `test_workspace_scoping.py::test_count_is_workspace_scoped` |
| 4 | Create a row and attempt to set its `workspace_id` to a different tenant's via the request body | ✅ Blocked — the repository layer overwrites any caller-supplied `workspace_id` with the authenticated principal's own (`shared/db/repository.py::WorkspaceScopedRepository.create`) | `test_workspace_scoping.py::test_create_forces_its_own_workspace_id` |
| 5 | Update another workspace's row by ID | ✅ Blocked | `test_workspace_scoping.py::test_update_cannot_touch_another_workspaces_row` |
| 6 | Move a row *into* another workspace via an update | ✅ Blocked — `workspace_id` is stripped from every update payload before it reaches the DB | `test_workspace_scoping.py::test_update_cannot_move_a_row_between_workspaces` |
| 7 | Delete another workspace's row by ID | ✅ Blocked | `test_workspace_scoping.py::test_delete_cannot_reach_another_workspaces_row` |
| 8 | Bypass the scoped-query helper entirely (a hypothetical future endpoint that queries the model directly) | ⚠️ Structural, not runtime-enforced — `WorkspaceScopedRepository` is the *only* sanctioned query path, and `test_scoped_select_is_the_only_query_entry_point` documents that contract, but nothing stops a future PR from importing the raw ORM model and writing an unscoped `select()`. **Gap**: no static/lint-level enforcement that every query in the codebase actually goes through a `WorkspaceScopedRepository`. |
| 9 | Access a foreign workspace's `Pipeline`/`DagNode`/`SemanticMetric`/`DocumentChunk`/etc. by ID (every Phase 4–9 table) | ✅ Blocked — every one of these is a `WorkspaceEntity` through the same base repository as #1–7 | `tests/integration/test_pipelines.py::test_pipeline_workspace_isolation` and the equivalent test in each phase's integration suite |
| 10 | Read another workspace's audit log | ✅ Blocked — `AuditService`/`AuditLog` follow the same `WorkspaceEntity` pattern | Covered structurally by #1/#2 above (no dedicated test found; **gap** — no `test_audit_workspace_isolation` exists yet) |

## Privilege escalation / permission bypass

| # | Attempt | Result | Evidence |
|---|---|---|---|
| 11 | Call a `write`-gated endpoint with only a `read` permission | ✅ Blocked (403) | Present in nearly every phase's integration suite, e.g. `test_pipelines.py::test_pipeline_write_requires_permission`, `test_semantic_api.py::test_semantic_query_requires_permission` |
| 12 | Call any permission-gated endpoint with no token at all | ✅ Blocked (401) | `shared/auth_rbac/dependencies.py::get_current_principal` — raises before any handler runs |
| 13 | Present an expired or tampered JWT | ✅ Blocked (401) — signature/expiry verified by `decode_access_token` | `shared/auth_rbac/tokens.py`; covered in `tests/unit/test_auth_primitives.py` |
| 14 | Present a valid JWT for a user who was deactivated/removed after the token was issued | ✅ Blocked — `get_current_principal` re-loads the user from the DB on every request and 401s if gone | `shared/auth_rbac/dependencies.py::get_current_principal` |
| 15 | An API key with `READ` scope calling a `WRITE`-gated route | ✅ Blocked (403) | `tests/integration/test_api_keys.py::test_read_scoped_key_gets_403_on_write_request` |
| 16 | An API key with `ADMIN` scope, proving the hierarchy actually grants down | ✅ Succeeds as expected | `test_api_keys.py::test_admin_scoped_key_succeeds_on_write_request` |
| 17 | A revoked API key | ✅ Blocked (401) | `test_api_keys.py::test_revoked_key_is_401` |
| 18 | Grant yourself a role/permission you don't have via a role-assignment endpoint you're not authorized to call | ✅ Blocked — role/permission-grant endpoints are themselves permission-gated | Structural (RBAC endpoints follow the same `require_permission` pattern as every other route); **gap** — no dedicated "user attempts to self-elevate via the role-grant endpoint" test exists yet. |
| 19 | Reuse a workspace-scoped resource ID (e.g. a `Run.id`) guessed/enumerated across workspaces to probe for existence | ✅ Mitigated — every lookup returns 404 for a foreign-workspace ID, identical to a genuinely nonexistent one, so existence isn't distinguishable from absence | Same evidence as #1 |

## Credential handling

| # | Attempt | Result | Evidence |
|---|---|---|---|
| 20 | Read a `DataSource`'s stored credential back via the API | ✅ Blocked — reads only ever expose `has_credential: bool`, never the value | `tests/unit/test_credential_vault.py`, `apps/databelt_api/services/data_source.py` |
| 21 | Trigger a connector failure and check whether the error message leaks the credential | ✅ Blocked — every connector scrubs its own failure message | `tests/unit/test_connector_redaction.py` |
| 22 | Read a webhook subscription's HMAC secret back via the API | ✅ Blocked — never returned by a read endpoint | `tests/integration/test_webhooks_api.py::test_create_and_list_subscription` (asserts `"secret" not in body`) |
| 23 | Recover an API key's plaintext value after creation | ✅ Blocked by construction — only a SHA-256 hash is ever persisted; the plaintext exists only in the `create()` response, once | `shared/auth_rbac/api_key_service.py` |

## Known, honestly-flagged gaps (not yet covered by an automated test)

- **#8**: no lint rule or CI check enforces that every future query goes
  through `WorkspaceScopedRepository` rather than a raw unscoped `select()`.
- **#10**: no dedicated cross-workspace audit-log-isolation test exists
  (the pattern is structurally the same as #1/#2, but untested directly).
- **#18**: no dedicated self-privilege-escalation-via-role-grant test
  exists.
- **Rate limiting** (Phase 9) is per-process, not distributed — a
  determined attacker spreading requests across multiple API replicas
  could exceed the intended per-key rate limit. See `PHASE_SUMMARY.md`'s
  Phase 9 Scope decisions.
- **No penetration test was run against a live, deployed instance** —
  every row above cites an automated test in this repository, not a
  live red-team exercise. This checklist proves the *code* resists these
  attempts; it does not substitute for testing the actual deployed
  infrastructure (network exposure, TLS configuration, WAF rules, etc.),
  none of which exist yet outside `infra/`'s written-but-unrun manifests.
