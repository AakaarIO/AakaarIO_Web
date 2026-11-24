# Deploying AakaarIO to EC2

One server runs everything with Docker. Porkbun keeps the DNS. Caddy gets the
HTTPS certificates.

```
Browser ──HTTPS──► EC2: gateway (Caddy, ports 80/443)
                     ├─ /            web app (static files in the image)
                     ├─ /api/*       AakaarIO API
                     ├─ /crm*        ORION web app
                     └─ /orion/*     ORION APIs
                   Private to Docker: Postgres, Redis, workers
```

Only ports 22, 80 and 443 are open. Databases are never published.

## The workflow

| Stage | Who | How often |
|---|---|---|
| 1. Prepare the server | once | `server-setup.sh`, then clone and fill in `.env` |
| 2. Deploy without the public gateway | once | `deploy.sh --before-dns` |
| 3. Switch DNS | once | `dns.py cutover <ip> --yes` |
| 4. Go live | once | `deploy.sh` |
| 5. Release | every release | Actions > Deploy to production > Run workflow |

### 1. Prepare the server

Needs: Ubuntu or Debian, an Elastic IP, security group open on 22 (your IP), 80
and 443, and 4 GB of RAM (2 GB works with the swap this adds, but builds are slow).

```bash
scp deploy/ec2/server-setup.sh <user>@<ip>:
ssh <user>@<ip> 'sudo bash server-setup.sh <user>'
```

It prints a public key. Add it on GitHub under Settings > Deploy keys, read-only
(needs repo admin), then log in again and run the clone command it printed.

```bash
cd /opt/aakaario
cp deploy/ec2/env.production.example .env
chmod 600 .env
nano .env      # model keys, mail, Google sign-in
```

`start.sh` generates every other secret on the first run. The `.env` on the
server is the only copy of them: keep a copy in a password manager.

### 2. Deploy without the public gateway

```bash
deploy/ec2/deploy.sh --before-dns
```

Starts everything except the gateway and checks it. Caddy stays off until DNS
points here, because asking for certificates too early can hit Let's Encrypt's
limits on failed attempts.

### 3. Switch DNS (from a machine with the Porkbun key)

The key lives in `~/.config/aakaario/porkbun.env`, with API Access turned on for
the domain.

```bash
python3 deploy/ec2/dns.py check                  # read-only, saves a backup
python3 deploy/ec2/dns.py cutover <ip>           # shows the changes
python3 deploy/ec2/dns.py cutover <ip> --yes     # makes them
```

It changes only the apex and `www`. Mail, TXT and NS records are never touched.
It refuses if a URL forward on the apex or `www`, or a CAA record, would get in
the way.

Do this only while the domain is on Porkbun's nameservers. If it moves to
Cloudflare, these records stop having any effect.

### 4. Go live

Wait until `dig +short aakaario.com` shows the server's IP, then on the server:

```bash
deploy/ec2/deploy.sh
```

Add `https://aakaario.com/api/v1/app/user/auth/google/callback` to the Google
OAuth client's redirect URIs.

### 5. Every release after that

GitHub > Actions > **Deploy to production** > **Run workflow**, choose `main`.
It runs the tests, then deploys exactly that commit. Nothing deploys on a push.

Repo secrets (needs repo admin):

| Secret | Value |
|---|---|
| `EC2_HOST` | The Elastic IP |
| `EC2_USER` | The SSH user |
| `EC2_SSH_KEY` | A private key made just for deploys, with its public half in the server's `authorized_keys` |
| `EC2_KNOWN_HOSTS` | Output of `ssh-keyscan <ip>` |

Without Actions, the same thing by hand: `ssh <user>@<ip> /opt/aakaario/deploy/ec2/deploy.sh`.

## What a deploy does

1. Backs up all databases to `~/aakaario-backups` (the newest 14 are kept).
2. Checks out the commit and rebuilds the images. The old version keeps serving
   during the build.
3. Runs migrations and restarts the services.
4. Runs `smoke.sh`: home page, API, sign-in page, CRM, redirects, and that API
   docs and metrics stay off.
5. If a check fails, returns to the previous commit by itself and reports failure.

## When something goes wrong

| Problem | Do this |
|---|---|
| A release is bad | Run the workflow with `rollback`, or `deploy.sh --rollback` on the server |
| The domain must go back | `python3 deploy/ec2/dns.py restore ~/.config/aakaario/dns-backups/<file> --yes` |
| Data must be restored | `gunzip -c <backup> \| docker compose exec -T postgres psql -U platform postgres` into a stack with empty databases (this replaces data; rehearse it first) |
| See what's happening | `docker compose ps`, `docker compose logs -f aakaario-api gateway` |

A rollback restores code, not data. Migrations only add, so older code keeps
working on the newer schema.

## Not covered yet

- **Offsite backups.** Backups sit on the server's own disk, so losing the server
  loses them. Copy them to S3 before real customers arrive.
- **Customer sites.** Deployer sites need their own domain, a wildcard record,
  `SITES_DOMAIN`, and on-demand TLS. See `API-Server/SITEHOST.md`.
- **Live payments.** Checkout stays off until live Razorpay keys are in `.env`.
- **Monitoring.** Nothing alerts when the site goes down. Add an uptime check.
