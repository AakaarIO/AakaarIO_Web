# AakaarIO docs: the brain

This folder is the project's memory. Every note links to the others, so you can start
anywhere and follow the chain. When something changes, update the note it belongs to and
add a line to the [changelog](brain/changelog.md).

## How to read these docs

1. **New here?** Read [Startup](brain/startup.md), then the [System map](brain/system-map.md).
2. **Want to know what exists?** See [Features](brain/features.md).
3. **Want to know what changed and when?** See the [Changelog](brain/changelog.md).
4. **Shipping or fixing the server?** See [Deploy and operations](brain/deploy-and-ops.md).
5. **Why is it built this way?** See [Decisions and rules](brain/decisions-and-rules.md).
6. **What's left to do?** See [Open items](brain/open-items.md).
7. **AWS: what we run there and how to operate it?** See [AWS](brain/aws.md).
8. **ORION features and test checklist?** See [ORION features](brain/orion-features.md).
9. **Who can do what in ORION (AEGIS)?** See [ORION AEGIS](brain/orion-aegis.md).
10. **Architecture review (DDIA) and the plan for user data?** See [System design](brain/system-design.md).
11. **Working with AI agents on this repo?** See [Agent workflow](brain/agent-workflow.md).

Each note starts with a **Links** line: the notes it depends on and the notes that depend
on it. Follow those to move through the map.

## The map

```mermaid
graph LR
  README[docs/README<br/>start here] --> Startup
  README --> Map[System map]
  Startup --> Map
  Map --> Features
  Map --> Ops[Deploy and ops]
  Features --> Changelog
  Ops --> Changelog
  Features --> Open[Open items]
  Ops --> Open
  Decisions[Decisions and rules] --> Features
  Decisions --> Ops
  Agents[Agent workflow] --> Decisions
  Agents --> Open
  Map --> AWS[AWS]
  Map --> SD[System design]
  Features --> OF[ORION features]
  SD --> Open
  AWS --> Ops
  Map --> Deep[Deep docs]
  Deep --> ACE[ace/ credit engine]
  Deep --> Orion[Orion/docs]
  Deep --> Web[UI-Server/docs]
  Deep --> API[API-Server/*.md]
  Deep --> EC2[deploy/ec2]
```

## Deep docs (detail behind the brain)

| Area | Where |
|---|---|
| Credit engine (ACE): API, schema, pricing, refunds, security | [ace/](ace/) |
| Architecture diagrams (SVG) | [diagrams/](diagrams/) |
| Payments (Razorpay) | [razorpay-payments.md](razorpay-payments.md) |
| AI guardrails and prompt caching | [AI_GUARDRAILS_AND_PROMPT_CACHING.md](AI_GUARDRAILS_AND_PROMPT_CACHING.md) |
| Deployer (customer app hosting) | [deployer.md](deployer.md), [deployer-validation.md](deployer-validation.md) |
| Release QA checklist | [qa-release-readiness.md](qa-release-readiness.md) |
| ORION CRM | [../Orion/docs/](../Orion/docs/) |
| Website UI plan | [../UI-Server/docs/WEBSITE_UI_OVERHAUL.md](../UI-Server/docs/WEBSITE_UI_OVERHAUL.md) |
| Backend pipeline, agents, prompts | [../API-Server/](../API-Server/) (`PIPELINE.md`, `BOSS_WORKFLOW.md`, `API_DOCS.md`) |
| Server setup and deploys | [../deploy/ec2/README.md](../deploy/ec2/README.md) |

_Last updated: 2026-11-28._
