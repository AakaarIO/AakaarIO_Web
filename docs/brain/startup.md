# Startup

**Links:** next → [System map](system-map.md) · ops → [Deploy and operations](deploy-and-ops.md)

## Run everything locally (Docker)

```bash
./start.sh            # first run creates .env secrets and wiring, then waits for the site
./start.sh --build    # rebuild images after code changes
./stop.sh             # stop
```

- Site and API gateway: <http://localhost:8080> (API under `/api/v1/...`, CRM under `/crm`).
- Settings and secrets live in `./.env`, created by `start.sh`. Never commit it.

## Work on the website with live reload

```bash
cd UI-Server
npm install
npx next dev -p 3000           # http://localhost:3000
```

- `UI-Server/.env.development.local` (local only) sets
  `NEXT_PUBLIC_API_BASE_URL=http://localhost:8080` so the dev site uses the Docker API.
- `compose.override.yaml` (local only, git-ignored) adds `http://localhost:3000` to the API's
  allowed origins.
- After any `npm install`, stop the dev server, `rm -rf .next`, and start it again.
  Installing while it runs causes 500 errors on every page.
- Read `UI-Server/AGENTS.md` first: this Next.js (16.x) differs from older versions; its
  guides are in `node_modules/next/dist/docs/`.

## Work on the CRM (ORION)

```bash
cd Orion/apps/web && npm install && npm run dev
```

## Production build check (do this before pushing website changes)

```bash
cd UI-Server && npx next build    # must end without "Error"
```
