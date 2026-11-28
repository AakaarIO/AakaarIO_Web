# System map

**Links:** ← [Startup](startup.md) · → [Features](features.md), [Deploy and operations](deploy-and-ops.md) · detail → [diagrams/](../diagrams/)

AakaarIO turns a plain-English idea into a live app with a pipeline of AI agents.
ORION is the bundled CRM. Both run on one server behind one gateway.

```mermaid
graph TD
  Browser -->|HTTPS| GW[gateway: Caddy :80/:443]
  GW -->|/| WEB[UI-Server: Next.js static export]
  GW -->|/api/*| API[aakaario-api: FastAPI, API-Server]
  GW -->|/crm*| OW[orion-web: Next.js, Orion/apps/web]
  GW -->|/orion/*| CRM[crm-api + databelt-api]
  API --> PG[(postgres)]
  API --> R[(redis)]
  CRM --> PG
  CRM --> R
  OWK[orion-worker + orion-beat] --> R
  API --> SH[sitehost / artifacts: hosted customer apps]
  API -->|outbox| CRM
```

## Repo folders

| Folder | What it is |
|---|---|
| `UI-Server/` | The website and app (Next.js 16, static export to `dist/`). Pages in `app/`, shared UI in `components/`. |
| `API-Server/` | Backend (FastAPI, Python 3.13): auth, builds, credits (ACE), payments, deployer. Alembic migrations. |
| `Orion/` | ORION CRM: `apps/web` (Next.js) and its APIs, workers and Data Belt. |
| `deploy/ec2/` | Production server scripts: deploy, auto-deploy, backup, DNS, smoke tests. |
| `deploy/windows/` | Older self-host option behind a tunnel. |
| `infra/`, `compose*.yaml` | Docker services. `compose.prod.yaml` is production. |
| `docs/` | This brain plus deep docs. |
| `Doc/` | Pricing spreadsheets and documents. |
| `design-kit/` | Brand and design assets. |

## Website app pages (UI-Server/app)

Build (`prompt-entry`), Templates, Gallery, Deploy (`deployer`), Maintain (`maintenance`),
Settings, Code, Pricing, Workspace, Editor, login/signup. The shared header is
`app/prompt-entry/_components/ConsoleHeader.jsx`; app-wide styles are `app/app-ui.css`
(active when `<html data-app>` is set).
