# Features

**Links:** ← [System map](system-map.md) · history → [Changelog](changelog.md) · gaps → [Open items](open-items.md)

Status: ✅ live · 🟡 partly done · ⏳ planned

## AakaarIO (website and builder)

| Feature | Status | Notes |
|---|---|---|
| Prompt → app build pipeline (Boss runs, agents) | ✅ | `API-Server/PIPELINE.md`, `BOSS_WORKFLOW.md` |
| Blueprint.io floating workspace after the prompt | ✅ | Nov 17 |
| Templates catalog (50) and personal template feed | ✅ | |
| Gallery, Deploy, Maintain, Settings, Code pages | ✅ | Same look as Build since Nov 28 |
| Deployer: host customer apps | ✅ | `docs/deployer.md` |
| Credits engine (ACE): reserve, meter, settle | ✅ | `docs/ace/` |
| Razorpay checkout and plans | 🟡 | Test keys work; **live keys pending** |
| Auth: sessions, 2FA, Google sign-in with 2FA | ✅ | |
| AI guardrails and prompt caching | ✅ | |
| Home page: earth and moon hero, glass app demo, moving accent border | ✅ | Nov 28 |
| Smooth page switches (View Transitions), Lenis scroll | ✅ | Nov 28 |
| Mascot (Arix) loader only when a page takes >450 ms | ✅ | Nov 28 |
| Target cursor and orange hover pill on all app pages | ✅ | Nov 28 |
| Custom 404 and error-recovery screens | ⏳ | Website plan phase 2 |
| Website "no AI slop" overhaul phases 1–4 | 🟡 | [plan](../../UI-Server/docs/WEBSITE_UI_OVERHAUL.md) |

## ORION CRM

| Feature | Status | Notes |
|---|---|---|
| Leads, deals, contacts, companies, tasks | ✅ | Shared data table, filters, bulk actions |
| CRM UI overhaul phases 1–4 | ✅ | [plan](../../Orion/docs/CRM_UI_OVERHAUL.md) |
| Calendar with Google Calendar and Meet | 🟡 | Needs the server switched to Google client `292986749256` |
| Team and Sync-up video meetings | ✅ | |
| Data Belt (governed data) | ✅ | |
| SSO from AakaarIO | ✅ | `diagrams/orion-sso.svg` |

## Platform

| Feature | Status | Notes |
|---|---|---|
| One-server EC2 production with Caddy HTTPS | ✅ | |
| Auto-deploy of newest `main` with health checks and rollback | ✅ | |
| Deploy without SSH (AWS Session Manager) | ⏳ | See [Open items](open-items.md) |
