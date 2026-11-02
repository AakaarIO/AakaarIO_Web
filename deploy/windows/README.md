# Hosting AakaarIO from a Windows PC

Status: **local production stack ready and tested; not public.** Publishing needs the two
decisions in [§6](#6-dns-and-the-tunnel-decisions-first) and an explicit `-Approved`.

## 1. Architecture

```
Browser ──HTTPS──► Cloudflare edge ──tunnel (outbound only)──► cloudflared on this PC
                                                                 │
          aakaario.com, www.aakaario.com ──► 127.0.0.1:8080  Caddy: UI-Server/dist (static export)
                                                     │         /api/* ──► 127.0.0.1:8000
          api.aakaario.com ───────────────────────► 127.0.0.1:8000  Uvicorn: FastAPI (app.cai:app)
                                                                    SQLite (API-Server/Database)
```

- **Web app**: Next.js 16 with `output: 'export'`: production is static files, served by
  Caddy. `next dev` and `next start` are not used. The API address is baked in at build time.
- **API**: FastAPI under Uvicorn, 1 worker (rate limits are in memory without Redis),
  `ENVIRONMENT=production`: strict `SECRET_KEY`, HTTPS-only session cookie, HSTS, no
  `/docs`, `/redoc` or `/openapi.json`.
- **Both listen on 127.0.0.1 only.** The tunnel dials out; no router port is opened and no
  database port is reachable from outside.
- **Not included**: ORION (CRM: Postgres, Redis, Celery) and Site Host customer sites
  (`*.aakaario.com`). Both need the Docker stack (`compose.yaml`).

## 2. One-time setup (a separate checkout of `main`)

Run from the repository you develop in; your dev checkouts are untouched.

```powershell
# Pinned to a commit (detached), so main stays free for your working copy.
git -C C:\CODE-DEV\project\AakaarIO worktree add --detach C:\CODE-DEV\project\aakaario-prod origin/main
cd C:\CODE-DEV\project\aakaario-prod
winget install --id CaddyServer.Caddy -e
winget install --id Cloudflare.cloudflared -e
py -3.13 -m pip install --user uv

Copy-Item deploy\windows\config.example.ps1 deploy\windows\config.ps1          # edit URLs/ports
Copy-Item deploy\windows\api.env.production.example API-Server\.env             # fill in secrets
.\deploy\windows\setup-backend.ps1      # locked deps into API-Server\.venv + migrations
.\deploy\windows\build-frontend.ps1     # UI-Server\dist for config.ps1's ApiUrl
```

Updating later, in the prod checkout: `git fetch origin`, then
`git checkout --detach origin/main` (deploys exactly what is on main), then `stop-all.ps1`,
`setup-backend.ps1`, `build-frontend.ps1`, `start-all.ps1`. `git log -1` shows what runs.

## 3. Scripts (`deploy\windows`)

| Script | Does |
| --- | --- |
| `setup-backend.ps1` | `uv sync --frozen --no-dev`, checks `.env` is production, runs migrations |
| `build-frontend.ps1` | `npm ci`, `next build` with `NEXT_PUBLIC_API_BASE_URL` = `ApiUrl` |
| `start-backend.ps1` | Uvicorn on `127.0.0.1:ApiPort`, waits for `/api/status` |
| `start-frontend.ps1` | validates the Caddyfile, serves `dist` on `127.0.0.1:WebPort` |
| `start-tunnel.ps1 -Approved` | validates ingress, connects the tunnel (refuses without `-Approved`) |
| `start-all.ps1 [-WithTunnel -Approved]` | backend, web app, optionally the tunnel, then status |
| `stop-all.ps1` | stops the tunnel first, then the web app and the API |
| `status.ps1 [-Public]` | what runs, and health checks (local, or also the public URLs) |

Logs: `logs\deploy.log` (every script), `logs\<api|web|tunnel>.out.log` / `.err.log`.
Each script exits non-zero on failure. `-Foreground` runs a service in the console.

## 4. Configuration that depends on the domain

| Setting | Where | Value |
| --- | --- | --- |
| API base for the browser | `config.ps1` `ApiUrl` (baked into the build) | `https://api.aakaario.com` |
| `FRONTEND_URL` | `API-Server\.env` | `https://aakaario.com` |
| `CORS_ORIGINS` | `API-Server\.env` | `https://aakaario.com,https://www.aakaario.com` |
| `TRUSTED_HOSTS` | `API-Server\.env` | the three hostnames + `127.0.0.1,localhost` |
| `GOOGLE_REDIRECT_URI` | `API-Server\.env` + Google Cloud Console | `https://api.aakaario.com/api/v1/app/user/auth/google/callback` |
| `TRUSTED_PROXY_HOPS` | `API-Server\.env` | `1` (Caddy passes the tunnel's `X-Forwarded-For` through unchanged) |
| WebSockets (canvas) | derived from `ApiUrl` | `wss://api.aakaario.com/...` |

Same origin also works: set `ApiUrl` = `PublicUrl`; Caddy proxies `/api` (no CORS needed).

## 5. Security

- Secrets live only in `API-Server\.env` and `%USERPROFILE%\.cloudflared\*.json`; both are
  outside git. Nothing secret is a `NEXT_PUBLIC_*` value.
- Production refuses Razorpay test keys, so checkout stays off until live keys exist.
- No port is opened on the router; 8080/8000 bind to 127.0.0.1.
- `/docs`, `/redoc`, `/openapi.json` are off in production; Caddy also refuses them and `/metrics`.
- Authentication, 2FA, rate limits and host checks are unchanged and on.

## 6. DNS and the tunnel: decisions first

Two facts found on 2026-11-03:

1. **aakaario.com and www.aakaario.com are live on Vercel** (A `216.198.79.1`,
   `www` CNAME `74d3c0d23420fef5.vercel-dns-017.com`). Pointing them at this PC replaces that site.
2. **Cloudflare Tunnel hostnames need the zone on Cloudflare** (moving the nameservers),
   or Cloudflare's partial CNAME setup, which is Business/Enterprise only. Porkbun stays the
   DNS provider only with the partial setup or a different tunnel provider.

### Records to add at Porkbun (additions only), by option

Never touch: the `NS` records, `MX smtp.google.com`, the SPF `TXT`, the
`google-site-verification` `TXT` records, any DKIM (`google._domainkey`) records.

- **Keep Vercel, API from this PC** (recommended first step), with Cloudflare partial setup:
  `CNAME api → api.aakaario.com.cdn.cloudflare.net`. Nothing else changes.
- **Whole site from this PC**, partial setup: the above, plus *edit* the apex `A` (or
  `ALIAS`) and the `www` `CNAME` to `aakaario.com.cdn.cloudflare.net` /
  `www.aakaario.com.cdn.cloudflare.net`. This takes the Vercel site down.
- **Nameservers moved to Cloudflare** (full setup): no Porkbun records; Cloudflare imports
  the zone (check every MX/TXT record is there before switching), and
  `cloudflared tunnel route dns aakaario <hostname>` creates the tunnel records.
- **ngrok with custom domains**: the CNAME targets ngrok gives for each hostname; Porkbun
  `ALIAS` for the apex.

### Creating the tunnel (Cloudflare)

```powershell
cloudflared tunnel login                         # opens the browser once
cloudflared tunnel create aakaario               # writes the credentials JSON
Copy-Item deploy\windows\cloudflared\config.example.yml $env:USERPROFILE\.cloudflared\aakaario.yml
# edit the UUID and credentials path in it, then:
cloudflared tunnel --config $env:USERPROFILE\.cloudflared\aakaario.yml ingress validate
```

## 7. Testing checklist

Local (before any DNS change):
- [ ] `setup-backend.ps1` and `build-frontend.ps1` succeed
- [ ] `start-all.ps1` → `status.ps1` shows api, web and web→api all 200
- [ ] `http://127.0.0.1:8080` loads; sign-up, sign-in, Build, pricing pages work
- [ ] `http://127.0.0.1:8000/docs` and `/openapi.json` return 404
- [ ] A request with `Host: evil.example` to the API is refused (400)
- [ ] `netstat -ano | findstr LISTENING` shows 8080/8000 on 127.0.0.1 only

Public (after approval, DNS and the tunnel):
- [ ] `status.ps1 -Public` all 200; certificates valid on every hostname
- [ ] `www` redirects to the apex; HTTP redirects to HTTPS
- [ ] Sign-up, sign-in, Google sign-in (redirect URI), Blueprint, canvas WebSocket
- [ ] Browser console: no CORS errors; API calls go to `ApiUrl`
- [ ] `https://api.aakaario.com/docs` → 404; mail (MX) still delivers

## 8. Rollback

- **Take it offline now**: `.\deploy\windows\stop-all.ps1` (the tunnel stops first).
- **DNS**: delete only the records you added (`api` CNAME); if the apex/`www` were edited,
  restore `A 216.198.79.1` and `CNAME www → 74d3c0d23420fef5.vercel-dns-017.com`.
- **Code**: `git -C C:\CODE-DEV\project\aakaario-prod checkout <previous commit>`, then
  `setup-backend.ps1`, `build-frontend.ps1`, `start-all.ps1`. Branches are never rewritten.
- **Tunnel**: `cloudflared tunnel delete aakaario` removes it entirely.
