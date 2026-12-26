# Setting up Nova, ORION's AI assistant

Done once per server. Nova runs on Sarvam 105B, on OpenAI's GPT-6 Luna or on Google Gemini.

## Sarvam (Sarvam 105B)

Nova uses Sarvam 105B for every kind of work when a Sarvam key is set. Create a
key in the Sarvam dashboard and set it on the server:

```
ORION_SARVAM_API_KEY=...
```

With several keys set, the order is Sarvam, then OpenAI, then Google.
`ORION_NOVA_PROVIDER=sarvam`, `openai` or `google` names one instead.

- **Same integration as OpenAI.** Sarvam serves the Responses API at
  `https://api.sarvam.ai/v2`, so `shared/integrations/openai_responses.py`
  speaks to both; the model's name picks the address and the key.
- **One model, no stand-in.** `SARVAM_STEPS` in
  `apps/crm_api/services/nova_models.py` sends every step to `sarvam-105b`.
  A busy moment is retried; it is not handed to another company's model.
  To try another model Sarvam serves, set for example
  `ORION_NOVA_MODELS='{"analysis.answer": ["glm5.3-flash"]}'`.
- **Its thinking is not handed back between lookups.** Measured 26 Dec 2026:
  Sarvam refused its own sealed reasoning about half the time it was returned
  ("not issued by this endpoint") and answered correctly every time without
  it, so Nova neither asks for it nor sends it.
- **Cost.** Rs 10 per million tokens in, Rs 25 out (introductory, 26 Dec 2026);
  thinking is billed as output. The estimate on Company, AI & API cost uses
  `ai_prices` in `shared/config/settings.py`.

## OpenAI (GPT-6 Luna)

1. Create a project key at <https://platform.openai.com/api-keys> and give the
   project credit. API traffic isn't used to train OpenAI's models, and Nova
   sends every request with `store: false`, so OpenAI doesn't keep the
   conversation.
2. Add it to the server's `.env` and restart ORION:

```
ORION_OPENAI_API_KEY=sk-proj-...
```

With both keys set, OpenAI is used. `ORION_NOVA_PROVIDER=google` switches back
without removing a key. On this machine, the key goes in
`Orion/.orion-cache/nova.env`.

How it runs (`shared/integrations/openai_responses.py`):

- **The Responses API, not Chat Completions.** On GPT-6, Chat Completions turns
  reasoning off whenever tools are offered, and Nova always offers its lookups.
- **The model's reasoning goes back encrypted** with the next turn
  (`include: reasoning.encrypted_content`), so it reasons across lookups
  without OpenAI storing anything.
- **Lookups are declared `strict: false`.** Strict tools make every filter
  required, and the model then fills in filters nobody asked for ("priority:
  low"), which hides most of the answer.
- **One model, different effort** (`OPENAI_STEPS` in
  `apps/crm_api/services/nova_models.py`): choosing lookups and quick answers
  think `low`; briefings, analysis, code and fixing an automation think
  `medium`. GPT-5.6 Luna takes over when GPT-6 Luna is busy or missing.
- **Prompt caching:** every request names a cache key per company and kind of
  work, so the instructions and lookup list are read from OpenAI's cache.

Measured 24 Dec 2026 on the demo company: "What is late?" 3.4 s (one
lookup); a full morning briefing 9.8 s (eight lookups); building a four-step
automation from one sentence 7 to 8 s.

Set the real prices for the cost estimate on the Company page:
`ORION_AI_PRICES='{"gpt-6-luna": [IN, OUT]}'` (US$ per million tokens).

## Google Gemini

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
