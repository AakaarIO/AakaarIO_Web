# Deployment status

Last updated: 2026-11-06. The steps themselves are in [README.md](README.md).

## Decisions

- Run everything on one EC2 server with Docker (website, API, CRM).
- Keep DNS on Porkbun. Don't switch the nameservers to Cloudflare for now, even
  though Cloudflare's email asks for it.
- Vercel is dropped. It only hosts a placeholder page today.
- No MCP servers: SSH for the server, Porkbun's API or dashboard for DNS.

## Server

| Item | Value |
|---|---|
| Instance | `i-009f32bfd0a82adec` (`aakaario-production`), `t2.medium` |
| Region | Sydney (`ap-southeast-2`); Mumbai would be faster for users in India |
| Elastic IP | `13.239.212.221` |
| SSH | `ssh aakaario-prod` (key: `~/.ssh/aakaario-key.pem`, user `ubuntu`) |
| OS and disk | Ubuntu 24.04, 38 GB, 3.8 GB RAM plus 4 GB swap |

## Status

**Live at https://aakaario.com** since 2026-11-06. Automatic checks passed; sign-up and
sign-in have not been tried by a real user yet.

## Phases

### Phase 1: Lock it in
- [x] Commit and push the deployment files and the worker fix to `main`
- [x] Put the server on that same commit
- [x] Remove the throwaway rehearsal stack from the dev machine
- [ ] Save a copy of the server's `.env` in a password manager

### Phase 2: Confirm the live site
- [ ] Add `https://aakaario.com/api/v1/app/user/auth/google/callback` to the Google OAuth client
- [ ] Test sign-up, the email code, sign-in, Google sign-in and the CRM login

### Phase 3: Release button
- [ ] Add the server's read-only deploy key on GitHub (needs repo admin), then point the server's `origin` at GitHub
- [ ] Add the Actions secrets (needs repo admin)
- [ ] Choose a safe SSH route for Actions: port 22 only allows listed IPs today
- [ ] Run the first deploy from the button

### Phase 4: Safety net
- [ ] Copy backups off the server, and rehearse a restore
- [ ] Add uptime alerts
- [ ] Finish the rollback tests: a deliberately bad release, and manual `--rollback`
- [ ] Fix email: SPF only allows Porkbun, and no Google DKIM record was found
- [ ] Add a lockfile to ORION, so builds can't pick up surprise versions

### Phase 5: Finish the product
- [ ] Review and merge `fix/security-review-2` (don't merge `test-latest`: it deletes most of the repo)
- [ ] Add live Razorpay keys
- [ ] Customer sites: their own domain, wildcard record, on-demand TLS
- [ ] Decide between Sydney and Mumbai

## Known limits

- The server's `origin` is a bare repo on the server (`/opt/aakaario-origin.git`), not
  GitHub, until the deploy key is added. Until then, push releases to it from a dev machine.
- ORION has no lockfile. `kombu` is pinned below 5.7 because 5.7 needs `redis` 6.

## Don't touch at Porkbun

The `NS` and `MX` records, and the SPF and `google-site-verification` `TXT` records.
