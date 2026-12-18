# Setting up GitHub for ORION

Done once per server, by someone who can create a GitHub App and edit the
server's `.env`. After that, each company's Admin connects their own account
from **Connectors → GitHub**.

## 1. Create the app

On GitHub: your profile picture → **Settings → Developer settings → GitHub Apps
→ New GitHub App**. To own it from an organization, open that organization's
settings instead.

| Field | Value |
|---|---|
| GitHub App name | Something unique, such as `ORION by AakaarIO` |
| Homepage URL | `https://aakaario.com` |
| Callback URL | `https://orion.aakaario.com/connectors/github` |
| Expire user authorization tokens | Leave on |
| Request user authorization (OAuth) during installation | **Off** |
| Setup URL | Leave empty |
| Webhook → Active | On |
| Webhook URL | `https://orion.aakaario.com/orion/crm/api/v1/github/webhook` |
| Webhook secret | A long random string. Keep it for step 3 |

ORION runs at the root of `orion.aakaario.com`: the web app answers there
(hence the callback URL), and the CRM API is under `/orion/crm/`, which the
server's Caddy strips before passing it on (`deploy/ec2/Caddyfile`), hence the
webhook URL.

**Repository permissions:**

| Permission | Access | Why |
|---|---|---|
| Issues | Read and write | bug reports become issues; the Issues tab |
| Pull requests | Read-only | the Pull requests tab; Nova |
| Contents | Read-only | commits and branches; Nova reads code |
| Metadata | Read-only | added by GitHub |

If the app already exists, add what's missing and save. GitHub then asks each account
that installed it to accept the new permissions; until they do, Nova says it
isn't allowed to read that repository.

**Organization permissions:** Projects → *Read and write*. Needed only to put
issues on a project board.

**Subscribe to events:** Issues, Pull request, Push, Create, Delete.
(Installation events are always sent.) Without them the GitHub page still fills
in, from the catch-up every 15 minutes, just not straight away.

**Where can this app be installed?** *Any account* if your customers will use
it, *Only on this account* for yourself.

For a local server, add a second Callback URL:
`http://localhost:3000/connectors/github`. GitHub can't reach `localhost`, so
webhooks don't arrive there; use the refresh button on a task instead.

## 2. Collect its keys

On the app's page:

- **Client ID**, near the top.
- **Generate a new client secret**. It is shown once.
- **Generate a private key**. A `.pem` file downloads.
- The app's **slug**: the last part of its public address,
  `github.com/apps/<slug>`.

## 3. Add them to the server's `.env`

```
ORION_GITHUB_APP_SLUG=orion-by-aakaario
ORION_GITHUB_CLIENT_ID=Iv1.…
ORION_GITHUB_CLIENT_SECRET=…
ORION_GITHUB_WEBHOOK_SECRET=…
ORION_GITHUB_PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----\n…\n-----END RSA PRIVATE KEY-----"
```

The private key goes on one line, with `\n` where its line breaks were.

Never commit these or send them in chat. Delete the downloaded `.pem` once it
is in place.

Restart ORION. **Connectors → GitHub** then offers *Connect GitHub*.

## 4. Connect (each company's Admin)

1. Install the app on the account that holds the repositories, choosing which
   ones it may use.
2. In ORION: **Connectors → GitHub → Connect GitHub**.
3. For each repository tick **Report bugs**, **Nova can read**, or both, and pick
   a board if you use one.

**Nova can read** opens that repository to everyone in the company through Nova,
whatever their GitHub access, and sends what Nova reads to Google's AI. It is off
until an Admin ticks it. Nova never writes to GitHub, and refuses files that
usually hold secrets (`.env`, `.pem`, `.key` and similar).

## The GitHub page

**GitHub** in the sidebar lists, for each repository ticked for **Report bugs**
or **Nova can read**, its commits, branches, pull requests and issues, for
everyone who can see tasks. ORION fills it in when the repositories are saved,
from webhooks as things happen, and every 15 minutes (the `github.track` job in
the Celery beat) to catch anything a webhook missed: the default branch's
commits of the last 30 days, all branches, and the most recently updated pull
requests and issues (a few hundred of each at most).

A commit, branch or pull request is linked to a task when its message, name,
title or description contains the task's id, or the number of the issue ORION
made for that task (`#12`, or a branch named like `12-fix-total`). Linked ones
show on the task.

GitHub users aren't matched to ORION people yet; the page shows GitHub logins.

## Good to know

- ORION lists only repositories the person connecting can write to.
- A new repository appears after **Update access**.
- **Personal accounts:** issues work. GitHub's documentation doesn't say whether
  apps may use project boards there; if it refuses, ORION says so and still
  creates the issue.
- Names and email addresses are never put in an issue, because a repository may
  be public. The title and description are.
