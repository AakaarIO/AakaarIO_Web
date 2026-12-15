# ORION AEGIS: access control

**Links:** ← [ORION features](orion-features.md) · code → `Orion/shared/aegis/`, `Orion/apps/crm_api/routers/aegis.py`

One identity, one policy engine, every resource, agent and action. AEGIS is
ORION's shared authorization layer. It is not a set of separate permission
screens per module.

## What decides access

| Layer | Where | What it does |
|---|---|---|
| RBAC | `shared/auth_rbac/levels.py` | Each level holds one system role with default permissions. |
| ReBAC | `levels.reach`, `levels.department_members` | Reporting lines, plus a Manager's departments and their teams. |
| PBAC (explicit deny) | `access_policies`, effect `deny` | Removes a permission or `resource:*` or `*`. Deny always wins. |
| JIT | `access_policies`, effect `allow` | Grants one permission for 1 to 168 hours. It must expire. |
| Agents | `agent_identities` | Own identity and permission list, capped by what the owner can do now. |
| PDP | `shared/aegis/pdp.py` | `effective_permissions` runs on every request in `load_principal`. |
| PEP | `require_permission(...)` on routers | Server side only. The UI never enforces anything. |
| Audit | `audit_logs` | Every AEGIS change is written as `aegis.*`. Secrets are redacted. |

A new deny or an expired grant takes effect on the next request, with no new
token needed.

## Hierarchy

Owner (5) · Admin (4) · Manager (3) · Team Lead (2) · Employee (1).

- "Owner Group" means every Owner. There can be several, all equal.
- A Manager's reach covers their reporting line plus everyone on teams in the
  departments they manage.
- A Team Lead manages their own team through the Teams page. They cannot raise
  anyone's level.

## Delegation rules (enforced in `apps/crm_api/routers/aegis.py`)

- Nobody changes their own access.
- Policies target only people below you (`levels.can_manage`), and only Admin+
  can set them.
- A grant can only pass on a permission the granter holds.
- An agent never gets more than its owner. It never holds `aegis:write`,
  `workspace:admin`, `api_keys:write`, `webhooks:write` or
  `integrations:write`.
- When the owner is deactivated, the agent stops. Revoking an agent is
  immediate.
- A Manager can only move a team between two departments they both manage.

## Product decisions (spec section 15), as implemented

| Question | Decision |
|---|---|
| Owner Group model | Several equal Owners. The last Owner cannot be removed (existing rule). |
| Managers and departments | A Manager may manage several departments, and a department may have several managers. |
| Team Leads and teams | A Team Lead may lead several teams. |
| Dual roles | One level per person. Being a lead on a team is separate, so a Manager can also lead a team. |
| Approval limits | Not built yet (Phase 5). |
| Restricted records | Not built yet (Phase 3, attribute rules). |

## Roadmap status

| Phase | Status |
|---|---|
| 1. Org foundation (levels, reporting lines, departments, teams, tenant isolation) | Done |
| 2. Core authorization (catalog, server-side enforcement, central PDP) | Done |
| 3. Fine-grained policies | Explicit deny is done. Attribute and resource-level rules are next. |
| 4. AI and service identities | Agent identities and scoped permissions are done. Nova still needs to run as its agent identity. |
| 5. Approvals and privileged access | JIT grants are done. Access requests, two-person approval and break-glass are next. |
| 6. Risk and session security | Not started. Sessions already revoke through `token_version`. |
| 7. Audit and verification | Authorization tests run in CI (`tests/integration/test_aegis.py`). |

## Screens

- **Security & Access** (`/security`, needs `aegis:read`): Organization,
  Permission matrix, Policies, AI agents.
- **Admin Panel** (`/panel`): people, levels, invitations, audit.

## Setting up an organisation

```
python -m scripts.seed_org --csv /secure/path/members.csv
```

The CSV columns are `email,password,role[,name]`. Valid roles are Owner Group,
Owner, Admin, Manager, Team Lead and Employee. The file is git-ignored; delete
it once everyone has signed in. Passwords are never printed.
