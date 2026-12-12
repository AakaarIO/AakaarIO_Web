# AWS

**Links:** ← [System map](system-map.md) · → [Deploy and operations](deploy-and-ops.md), [Open items](open-items.md) · detail → [deploy/ec2/README.md](../../deploy/ec2/README.md), [deploy/ec2/STATUS.md](../../deploy/ec2/STATUS.md)

How AakaarIO uses AWS, how to operate it, and what each AWS feature does for us.
No keys or passwords belong in this file.

## What we use AWS for

Only **hosting**. One EC2 server runs the whole product with Docker: the website, the
AakaarIO API, ORION CRM, Postgres, Redis and the workers. AWS is not used for DNS
(Porkbun), email, AI models or payments (Razorpay).

```mermaid
graph LR
  User[Visitors] -->|aakaario.com, HTTPS 443| EIP[Elastic IP 13.239.212.221]
  EIP --> SG[Security group aakaario-production-sg]
  SG --> EC2[EC2 aakaario-production, t2.medium, Ubuntu 24.04]
  EC2 --> EBS[(EBS disk 38 GB: code, Docker data, databases, backups)]
  Dev[Developer PC] -->|SSH 22, allowed ranges only| SG
```

## Our resources

| Resource | Value | What it does |
|---|---|---|
| Account region | Sydney, `ap-southeast-2` | Where everything lives. Mumbai would be faster for users in India. |
| EC2 instance | `i-009f32bfd0a82adec`, name `aakaario-production` | The one server that runs everything |
| Instance type | `t2.medium` (2 vCPU, 4 GB RAM + 4 GB swap) | Enough for the site; builds are slow-ish |
| OS | Ubuntu 24.04 | |
| Disk (EBS) | 38 GB | Code in `/opt/aakaario`, Docker images, all database data, daily backups |
| Elastic IP | `13.239.212.221` | Fixed public address. DNS for `aakaario.com` points here. |
| Security group | `aakaario-production-sg` | The firewall (rules below) |
| Key pair | `aakaario-key` (private file `~/.ssh/aakaario-key.pem` on the dev PC) | SSH login as user `ubuntu` |

## Firewall (security group inbound rules)

| Port | Source | Why |
|---|---|---|
| 80 (HTTP) | `0.0.0.0/0` (everyone) | Redirects to HTTPS; Caddy uses it to get certificates |
| 443 (HTTPS) | `0.0.0.0/0` (everyone) | The website, API and CRM |
| 22 (SSH) | `223.236.0.0/16`, `110.224.0.0/16` | Admin and deploys from the home internet (its IP keeps changing) |
| 22 (SSH) | prefix list `pl-0e1bc5673b8a57acc` | AWS EC2 Instance Connect (browser SSH from the console) |

Databases, Redis and internal APIs are **never** opened to the internet; they're only
reachable inside Docker on the server.

## Everyday operations

| Task | How |
|---|---|
| Log in to the server | `ssh aakaario-prod` |
| Ship a change | Push to GitHub `main`; it goes live by itself in about 5–10 minutes ([how](deploy-and-ops.md)) |
| See what's live | `ssh aakaario-prod 'cat ~/.aakaario-deployed'` |
| Deploy log | `ssh aakaario-prod 'tail -50 ~/aakaario-autodeploy.log'` |
| Running services | `ssh aakaario-prod 'docker ps'` |
| Disk space | `ssh aakaario-prod 'df -h /'` |
| Restart the server | EC2 console → Instances → select → **Instance state → Reboot**. Docker restarts everything automatically. |
| Browser SSH (no PC key needed) | EC2 console → select instance → **Connect → EC2 Instance Connect** |
| Secrets | The server's `/opt/aakaario/.env`. Edit there; never commit it. |

## When SSH stops working

Cause: your home internet got a new IP outside the allowed ranges.

1. Find your IP: `curl -4 ifconfig.me`.
2. EC2 → **Security Groups** → `aakaario-production-sg` → **Edit inbound rules**.
3. Add an **SSH** rule with source `<first two numbers>.0.0/16` (e.g. `110.224.0.0/16`) → **Save rules**.

Long-term fix: **Session Manager** (below), which needs no open SSH port at all.

## Backups

- `deploy/ec2/backup.sh` dumps every database daily and before every deploy to
  `~/aakaario-backups` on the server, keeping the newest 14.
- **Risk:** backups are on the same disk as the data. If the instance or its disk is lost,
  the backups go too. Fix: EBS snapshots (below) or copying backups to S3.

## AWS features explained (and whether we use them)

| Feature | What it is | Us |
|---|---|---|
| **EC2** | Virtual servers you rent by the hour | ✅ our one server |
| **EBS** | The server's hard disk; survives reboots | ✅ 38 GB |
| **Elastic IP** | A public IP that stays the same even if the server is stopped or replaced | ✅ |
| **Security groups** | Firewall rules: which ports are open, and to whom | ✅ |
| **Key pairs** | SSH keys for logging in | ✅ |
| **EC2 Instance Connect** | SSH from the browser in the AWS console | ✅ allowed |
| **IAM** | Users, roles and permissions for AWS itself | 🟡 needed for Session Manager |
| **Systems Manager (Session Manager)** | Shell access without SSH or open port 22 | ⏳ planned |
| **EBS snapshots / Data Lifecycle Manager** | Automatic disk backups stored outside the server | ⏳ recommended |
| **S3** | File storage | ⏳ could hold off-server backups |
| **CloudWatch** | Metrics and alarms (CPU, disk, "server down") | ⏳ recommended: alarm on status check failure |
| **Billing / Budgets** | Cost tracking and alerts | ⏳ recommended: a monthly budget alert |
| Route 53 (DNS), SES (email), RDS (managed database) | | ❌ not used: DNS is on Porkbun, databases run in Docker |

## Costs (rough)

The `t2.medium` instance, 38 GB of EBS and the Elastic IP make up most of the bill.
Check **Billing → Bills** each month, and set a Budget alert so surprises email you.

## Next improvements

- [ ] Session Manager for deploys, then remove the home-IP SSH rules ([steps](open-items.md))
- [ ] Daily EBS snapshots (Data Lifecycle Manager, keep 7)
- [ ] CloudWatch alarm: instance status check failed → email
- [ ] AWS Budget alert
- [ ] Consider moving to Mumbai (`ap-south-1`) for faster access from India
