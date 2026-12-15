# Automations

Built in the browser, run by the CRM API (`apps/crm_api/services/automation.py`).

## How one runs

1. A lead, deal, contact or task changes. If an active automation is waiting for
   that, the change is noted in the same transaction.
2. Within seconds each matching automation gets a run. The steps it has at that
   moment are kept with the run, so later edits don't change it.
3. Steps run one at a time. Every step saves what it did.

Results are on the automation's **Results** tab, with links to what was made.

## What needs to be running

- Celery **worker** and **beat** (both are in `infra/`). Beat calls
  `automations.work` every 30 seconds: it starts schedules, resumes waits and
  picks up anything a restart interrupted.
- For one local server without Celery: `ORION_AUTOMATION_TICKER=true`.

## Settings

| For | Set |
|---|---|
| Send Email | `ORION_SMTP_HOST`, `ORION_SMTP_FROM`, and usually `ORION_SMTP_PORT` (587), `ORION_SMTP_USER`, `ORION_SMTP_PASSWORD` |
| Nova building automations, and the AI step | `ORION_GEMINI_API_KEY` (docs/NOVA_SETUP.md) |
| Slack | Nothing here. Each automation has its channel's webhook address |

## Rules worth knowing

- Only Owners and Admins can make or activate one; Managers can see results.
- Activating needs ORION Pro or the Automation add-on. Each plan has a number of
  runs a month; past it, runs are listed as not run, with the reason.
- An automation never starts itself, and a chain of them stops after three.
- If ORION restarts during a step that sends something, that step is not
  repeated. The run fails and says so.
- After several failures in a row (3 unless changed) it switches itself off.
- Web requests must be `https://` and can't reach private addresses.
