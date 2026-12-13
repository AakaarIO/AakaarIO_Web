# ORION features (test and fix list)

**Links:** ← [Features](features.md), [System map](system-map.md) · → [Open items](open-items.md) · detail → [Orion/docs](../../Orion/docs/)

Every ORION feature by category, with where its data comes from today and a test column.
Use this as the checklist to make ORION production ready: test each row in the GUI on
<https://aakaario.com/crm>, tick it, and log fixes in the [Changelog](changelog.md).

**Backend:** **Real** = saved through ORION's API and database · **Mock** = demo data or
UI only, nothing saved · **Check** = mixed or unclear; confirm while testing.

**GUI test:** ⬜ not tested · ✅ works · ❌ broken (add a note)

## 1. Core CRM

| Feature | Page | API | Backend | GUI test | Notes |
|---|---|---|---|---|---|
| Leads: list, create, edit, delete, bulk actions | `/crm/leads` | `crm_api/leads` | Real | ⬜ | |
| Contacts | `/crm/contacts` | `crm_api/contacts` | Real | ⬜ | |
| Companies | `/crm/companies` | `crm_api/companies` | Real | ⬜ | |
| Deals and pipeline stages (board) | `/crm/deals` | `crm_api/deals`, `pipeline_stages` | Real | ⬜ | |
| Tasks | `/crm/tasks` | `crm_api/tasks` | Check | ⬜ | Some demo data in the UI |
| Shared table: filter, sort, bulk select, undo delete | all lists | | Real | ⬜ | |
| Dashboard overview | `/crm/dashboard` | | Check | ⬜ | Confirm numbers are real |

## 2. Calendar and meetings

| Feature | Page | API | Backend | GUI test | Notes |
|---|---|---|---|---|---|
| Calendar events: create, edit, delete | `/crm/calendar` | `crm_api/calendar/events` | Real | ⬜ | |
| Connect Google Calendar (OAuth) | `/crm/calendar/google` | `calendar/google/*` | Real | ⬜ | Server must use Google client `292986749256` |
| Google Meet links on events | `/crm/calendar` | | Real | ⬜ | Needs Google connected |
| Connect Zoom (OAuth) | `/crm/sync-up/zoom` | `calendar/zoom/*` | Real | ⬜ | Needs Zoom app keys on the server |
| Teams | `/crm/team` | `crm_api/teams` | Real | ⬜ | |
| Sync-up rooms and meetings (start, edit) | `/crm/sync-up` | `crm_api/syncup` | Real | ⬜ | |

## 3. Automations

| Feature | Page | API | Backend | GUI test | Notes |
|---|---|---|---|---|---|
| Automation list, create, edit | `/crm/automations`, `/new`, `/[id]` | `crm_api/automation_store` | Check | ⬜ | |
| Automation templates | `/crm/automations/templates` | | Check | ⬜ | |
| Run history | `/crm/automations/[id]/runs` | | Check | ⬜ | |

## 4. Connectors and integrations

| Connector | Where | Backend | GUI test | Notes |
|---|---|---|---|---|
| Google Calendar / Meet | Calendar | Real (OAuth) | ⬜ | |
| Zoom | Sync-up | Real (OAuth) | ⬜ | |
| HubSpot | Connectors / Data Belt integrations | Real (OAuth + check) | ⬜ | Needs HubSpot app keys |
| Slack, Gmail, GitHub, Notion, Salesforce, Google Drive, Linear, Jira, Microsoft Teams, WhatsApp | `/crm/connectors`, AI | **Mock** | ⬜ | UI only (see `Orion/docs/AI_CONNECTORS.md`). Each needs a real OAuth app + backend before launch, or must be hidden/labelled "coming soon" |
| AakaarIO single sign-on | login from AakaarIO | Real | ⬜ | |
| API keys (workspace) | Data Belt settings | Real | ⬜ | Admin-scope keys only by admins (fix in this release) |
| Outgoing webhooks | Data Belt | Real | ⬜ | |

## 5. Data Belt (data platform)

| Feature | Page | API | Backend | GUI test | Notes |
|---|---|---|---|---|---|
| Overview | `/crm/data-belt/overview` | | Real | ⬜ | |
| Data sources: CSV upload, HTTP/API, Postgres, S3, Kaggle | `data-sources` | `sources`, `connectors/*` | Real | ⬜ | URL and CSV path checks added |
| Ingestion and ingest events | `ingestion` | `ingestion`, `ingest_events` | Real | ⬜ | |
| Pipelines and runs | `pipelines`, `pipelines/[id]` | `pipelines`, `runs` | Real | ⬜ | |
| Transformations and dbt | `transformations`, `dbt` | `transforms` | Real | ⬜ | dbt runs now stop after 30 min |
| Lakehouse tables (Delta) | `lakehouse` | `lakehouse` | Real | ⬜ | |
| Warehouse queries | `warehouse` | `warehouse` | Real | ⬜ | |
| Data quality checks | `data-quality` | `quality` | Real | ⬜ | |
| Schema registry | `schema-registry` | `schema_registry` | Real | ⬜ | |
| Semantic layer (metrics) | `semantic-layer` | `semantic` | Real | ⬜ | Stricter dimension-name check |
| Streaming | | `streaming` | Real | ⬜ | |
| Storage optimize (compact, retention) | `storage-optimize` | `storage` | Real | ⬜ | |
| Lineage | | `lineage` | Real | ⬜ | |
| Monitoring and logs | `monitoring` | `monitoring`, `logs` | Real | ⬜ | |
| Embeddings (pgvector) | | `embeddings` | Real | ⬜ | |
| APIs and integrations, external API | `apis-integrations` | `integrations`, `external` | Real | ⬜ | |
| Workspace settings | `settings` | `workspace_settings` | Real | ⬜ | |

## 6. Intelligence and AI

| Feature | Page | Backend | GUI test | Notes |
|---|---|---|---|---|
| AI assistant / connector board | `/crm/ai` | **Mock** | ⬜ | No backend calls found |
| Intelligence hub | `/crm/intelligence`, `/[id]` | **Mock** | ⬜ | Demo data; see `intelligence-hub-blueprint.md` |
| Analytics | `/crm/analytics` | Check | ⬜ | `crm_api/analytics` exists; some demo data |
| Reports | `/crm/reports` | **Mock** | ⬜ | |

## 7. Workspace and account

| Feature | Page | Backend | GUI test | Notes |
|---|---|---|---|---|
| Sign in, roles and permissions (RBAC) | login | Real | ⬜ | `rbac-penetration-checklist.md` |
| Onboarding questions | first sign-in | **Mock** | ⬜ | Not saved to the server |
| Settings | `/crm/settings` | Real | ⬜ | |
| Plan and billing | `/crm/plan` | **Mock** | ⬜ | |
| Notifications | `/crm/notifications` | **Mock** | ⬜ | |
| Emails | `/crm/emails` | **Mock** | ⬜ | Needs Gmail/Outlook connector |
| Habits | `/crm/habits` | **Mock** | ⬜ | |
| Command palette, keyboard shortcuts | everywhere | n/a | ⬜ | |

## Production-ready plan for ORION

1. **Merge pending fixes** from the `test` branch (Data Belt security and stability) — PR `fix/orion-pending-fixes`.
2. **Backend tests green** locally and in CI.
3. **GUI pass:** go through every row above, mark ✅/❌.
4. **Mock features:** for each, decide *build it* (real API + table) or *hide/label "coming soon"* before launch. Nothing should look saved when it isn't.
5. **Connectors:** finish real OAuth for the ones we launch with (suggested first: Gmail, Slack, Google Drive); put the app keys in the server `.env`.
6. **Server config:** Google client `292986749256`, Zoom and HubSpot app keys.
