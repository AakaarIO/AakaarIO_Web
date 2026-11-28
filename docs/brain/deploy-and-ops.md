# Deploy and operations

**Links:** ← [System map](system-map.md), [Startup](startup.md) · → [Changelog](changelog.md), [Open items](open-items.md) · detail → [deploy/ec2/README.md](../../deploy/ec2/README.md)

## Production

- One EC2 server (Sydney, `ap-southeast-2`), IP `13.239.212.221`, reached as `ssh aakaario-prod`.
- Security group `aakaario-production-sg`: 80/443 open; SSH only from allowed ranges.
- Code on the server: `/opt/aakaario`. Secrets: the server's `.env` (never in git or chat).

## How a change goes live

```mermaid
graph LR
  Dev[push to GitHub main] --> Mirror[PC timer aakaario-mirror: copies main to the server every 5 min]
  Mirror --> Timer[server timer aakaario-autodeploy]
  Timer --> Deploy[deploy.sh: build images, migrate, restart]
  Deploy --> Smoke[smoke checks]
  Smoke -->|pass| Live[live; hash in ~/.aakaario-deployed]
  Smoke -->|fail| Rollback[roll back; hash in ~/.aakaario-autodeploy-failed]
```

- Log: `~/aakaario-autodeploy.log` on the server.
- A failed commit is not retried. To retry: fix the cause, `rm ~/.aakaario-autodeploy-failed`,
  then `sudo systemctl start aakaario-autodeploy`.

## Known problems and fixes

| Symptom | Cause | Fix |
|---|---|---|
| `ssh: connect … Connection timed out` | Home IP changed; SG doesn't allow it | Add the new range to the SSH rule (now `223.236.0.0/16`, `110.224.0.0/16`). Long-term: Session Manager. |
| Deploy FAILED: `container name … migrate-1 is already in use` | Leftover migrate container | `docker ps -a \| grep migrate`, `docker rm -f <id>`, clear the failed marker, rerun |
| Build stops with `SecurityFatalError` | Next.js version has a known vulnerability | Upgrade Next.js to the patched version (16.4.6+) |
| Local dev: 500 on every page, `ensureInstrumentation is not a function` | `npm install` while dev server running | Stop it, `rm -rf .next`, start again |
| Google sign-in: `Error 403: access_denied` | Account not a test user of the OAuth app | Add it under Google Auth Platform → Audience → Test users |
