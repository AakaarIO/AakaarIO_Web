# Setting up Nova, ORION's AI assistant

Done once per server.

1. Create a key at <https://aistudio.google.com/apikey>.
2. **Turn on billing for that key's project.** On Google's free tier, what is
   sent can be used to improve Google's products. On the paid tier it isn't.
   Nova sends company data: names, deals, tasks and, if you connect GitHub, code.
3. Add it to the server's `.env` and restart ORION:

```
ORION_GEMINI_API_KEY=...
```

## Which model does what

Set in `apps/crm_api/services/nova_models.py`. Nova decides the kind of work from
the question's words, at once and for free.

| Work | Looks things up | Writes | If one is busy or slow |
|---|---|---|---|
| Quick answers | gemini-3.5-flash-lite | gemini-3.5-flash-lite | 3.1 Flash-Lite, 3.6 Flash |
| Analysis, code | gemini-3.5-flash-lite | gemini-3.6-flash | Gemini 4 Hydrogen, Flash-Lite |
| Building automations | | gemini-3.5-flash-lite; 3.6 Flash to correct mistakes | Gemini 4 Hydrogen |
| Writing in automations | | gemini-3.5-flash-lite | 3.1 Flash-Lite, 3.6 Flash |

Measured 15 Dec 2026 on Nova's own tasks: Flash-Lite chose the right lookups and
built a branching automation correctly every time, in 1 to 5 seconds. 3.6 Flash
and Gemini 4 took 4 to 19 and weighed the facts better. 3.8 Flash timed out or
was refused. Google's speed varies a lot by the hour.

To change one without a release:

```
ORION_NOVA_MODELS={"analysis.answer": ["gemini-4-hydrogen", "gemini-3.6-flash"]}
```

Never commit the key or send it in chat.

## What it does

- Answers from live ORION data: tasks, workload, sessions, on-time figures,
  calendar, deals, leads and contacts. For each question it looks things up again.
- Sees only what the person asking can see. An Employee asking about someone
  else's performance is told no, the same as on the page.
- Reads GitHub repositories an Admin opened to it (docs/GITHUB_SETUP.md).
- Prepares tasks. Nothing is created until the person presses **Create task**.
- Cannot change data, send anything, or open the Secure Vault.

## Limits and cost

- The plan sets questions a month for the whole company: 500 on Basic, 2,000 on
  Pro, plus any Nova add-on. The count resets on the 1st (India time). A question
  that failed isn't counted.
- 12 questions a minute for each person.
- Admins and Owners see calls, tokens and speed for each kind of work at the
  bottom of Nova's page.
- `python -m apps.crm_api.nova_costs` (or with a month: `2026-12`) lists what each
  company cost, by kind of work and model. An estimate: Google's bill is the truth.
- The Nova step in automations counts as a question too.
