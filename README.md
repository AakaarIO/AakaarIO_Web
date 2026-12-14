<div align="center">

<img src="./docs/assets/readme/banner.svg" alt="AakaarIO: from your idea to live software" width="100%" />

<img src="./UI-Server/public/assets/logoA.png" alt="AakaarIO Logo" width="200" />

<!-- Animated typing tagline -->
<a href="https://aakaario.com/">
  <img src="https://readme-typing-svg.demolab.com?font=Fira+Code&weight=600&size=22&pause=1000&color=FF7A18&center=true&vCenter=true&width=760&lines=Turn+a+plain-English+idea+into+a+live+app.;A+pipeline+of+specialized+AI+agents.;No+coding.+No+servers.+No+DevOps.;Fully+Automated+%E2%80%A2+Quality-Assured+%E2%80%A2+Always+Maintained" alt="Typing SVG" />
</a>

<br/>
<br/>

<!-- Orange / black themed badges -->
[![Frontend](https://img.shields.io/badge/Frontend-Next.js_16-0a0a0a?style=for-the-badge&logo=next.js&logoColor=FF7A18&labelColor=0a0a0a)](https://nextjs.org/)
[![Backend](https://img.shields.io/badge/Backend-FastAPI-0a0a0a?style=for-the-badge&logo=fastapi&logoColor=FF7A18&labelColor=0a0a0a)](https://fastapi.tiangolo.com/)
[![AI Engine](https://img.shields.io/badge/Engine-Python_3.13+-0a0a0a?style=for-the-badge&logo=python&logoColor=FF7A18&labelColor=0a0a0a)](https://www.python.org/)
[![Gemini](https://img.shields.io/badge/Model-Gemini-0a0a0a?style=for-the-badge&logo=googlegemini&logoColor=FF7A18&labelColor=0a0a0a)](https://ai.google.dev/)
[![Claude](https://img.shields.io/badge/Model-Claude-0a0a0a?style=for-the-badge&logo=anthropic&logoColor=FF7A18&labelColor=0a0a0a)](https://www.anthropic.com/)

[![License](https://img.shields.io/badge/License-MIT-FF7A18?style=for-the-badge&labelColor=0a0a0a)](UI-Server/LICENSE)
[![CI](https://github.com/AakaarIO/AakaarIO_Web/actions/workflows/ci.yml/badge.svg)](https://github.com/AakaarIO/AakaarIO_Web/actions/workflows/ci.yml)
[![Deploy](https://github.com/AakaarIO/AakaarIO_Web/actions/workflows/deploy.yml/badge.svg)](https://github.com/AakaarIO/AakaarIO_Web/actions/workflows/deploy.yml)
[![Release](https://img.shields.io/badge/Release-v0.2.0-FF7A18?style=for-the-badge&labelColor=0a0a0a)](https://github.com/AakaarIO/AakaarIO_Web/releases)
[![Status](https://img.shields.io/badge/Status-Active_Development-FF7A18?style=for-the-badge&labelColor=0a0a0a)](#roadmap)
[![PRs](https://img.shields.io/badge/PRs-Welcome-FF7A18?style=for-the-badge&labelColor=0a0a0a)](#contributing)

<br/>

[**aakaario.com**](https://aakaario.com/) &nbsp;•&nbsp; [**Documentation**](#table-of-contents) &nbsp;•&nbsp; [**Quick Start**](#quick-start-guide) &nbsp;•&nbsp; [**Contact**](https://www.instagram.com/aakaar.io)

</div>

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## Live Site

Production runs at **[aakaario.com](https://aakaario.com/)**and updates automatically on every merge to `main`.

| Page | Link |
| :--- | :--- |
| Home | [aakaario.com](https://aakaario.com/) |
| Pricing | [/pricing](https://aakaario.com/pricing) |
| Templates | [/templates](https://aakaario.com/templates) |
| Gallery | [/gallery](https://aakaario.com/gallery) |
| Log in · Sign up | [/login](https://aakaario.com/login) · [/signup](https://aakaario.com/signup) |
| Describe your app | [/prompt-entry](https://aakaario.com/prompt-entry) |
| Workspace | [/workspace](https://aakaario.com/workspace) |
| Editor · Code | [/editor](https://aakaario.com/editor) · [/code](https://aakaario.com/code) |
| Deployer · Deployments | [/deployer](https://aakaario.com/deployer) · [/deployments](https://aakaario.com/deployments) |
| Maintenance | [/maintenance](https://aakaario.com/maintenance) |
| Settings | [/settings](https://aakaario.com/settings) |
| ORION CRM | [/orion](https://aakaario.com/orion) |
| Health | [/health](https://aakaario.com/health) |

Pages after login need an account.

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## What is AakaarIO?

**AakaarIO**is a full-stack platform that makes building software as easy as writing a message to a friend. You describe your idea in plain English, and a team of orchestrated **AI agents**designs, builds, connects, deploys, and maintains the application for you.

> **Our Mission:**Make web application building accessible to everyone. No prior technical knowledge required — all you need is English to explain your idea.

### Who is it for?

| Persona | The Problem We Solve |
| :--- | :--- |
| **Startup Founders**| *"I want to build my product fast without a technical team."* |
| **Business Owners**| *"I want to automate my operations and manage everything easily."* |
| **Agencies & Freelancers**| *"I want to deliver projects faster for my clients and scale my service."* |

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## Table of Contents

- [YC demo login and reviewer guide](docs/YC_DEMO_ACCESS.md)
- [Live Site](#live-site)
- [What is AakaarIO?](#what-is-aakaario)
- [The AI Agent Pipeline](#the-ai-agent-pipeline)
- [Boss Agent — The Quality Gatekeeper](#boss-agent--the-quality-gatekeeper)
- [Your Journey — Idea to Live App](#your-journey--idea-to-live-app)
- [End-to-End User Workflow](#end-to-end-user-workflow)
- [AI Model Layer](#ai-model-layer)
- [Key Features](#key-features)
- [System Architecture](#system-architecture)
- [How the Integrations Work](#how-the-integrations-work)
- [Built to Scale](#built-to-scale-what-we-keep-what-we-change)
- [Technology Stack](#technology-stack)
- [Project Structure](#project-structure)
- [Quick Start Guide](#quick-start-guide)
- [Configuration](#configuration)
- [API Reference](#api-reference)
- [Security](#security)
- [Roadmap](#roadmap)
- [How Code Goes Live (CI/CD & Releases)](#how-code-goes-live-cicd--releases)
- [Working with AI Agents (Herdr)](#working-with-ai-agents-herdr)
- [Contributing](#contributing)
- [License](#license)

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## The AI Agent Pipeline

<p align="center"><img src="./docs/assets/readme/pipeline.svg" alt="AI agent pipeline" width="100%" /></p>

At the heart of AakaarIO is a pipeline of **specialized agents**, each an expert at one stage of software delivery. **One agent works at a time**, and each hands its output to the next only after it passes quality control.

```mermaid
flowchart LR
    IDEA([Your Idea]) --> D

    subgraph PIPE [THE AI AGENT EXECUTION PIPELINE · One Agent Works at a Time]
        direction LR
        D["<b>0 · AI Discovery</b><br/>Asks smart questions<br/>about your business"]
        A1["<b>1 · Blueprint Agent</b><br/>System architecture<br/>DB schema · API spec"]
        A2["<b>2 · Frontend Agent</b><br/>UI components<br/>Pages · State"]
        A3["<b>3 · Backend Agent</b><br/>API dev · Business logic<br/>DB queries · Auth"]
        A4["<b>4 · Connect Agent</b><br/>Integrate FE + BE<br/>API connection"]
        A5["<b>5 · Deploy Agent</b><br/>Dockerize · Cloud<br/>Domain · SSL"]
        A6["<b>6 · Maintenance Agent</b><br/>Monitor · Bug fixes<br/>SEO · Backups"]

        D --> A1 --> A2 --> A3 --> A4 --> A5 --> A6
    end

    A6 --> LIVE([Live, Optimized App])

    classDef endpoint fill:#fde68a,stroke:#d97706,stroke-width:2px,color:#000;
    classDef discovery fill:#fef3c7,stroke:#f59e0b,color:#000;
    classDef bp fill:#dbeafe,stroke:#2563eb,color:#000;
    classDef fe fill:#dcfce7,stroke:#16a34a,color:#000;
    classDef be fill:#fee2e2,stroke:#dc2626,color:#000;
    classDef conn fill:#ede9fe,stroke:#7c3aed,color:#000;
    classDef dep fill:#cffafe,stroke:#0891b2,color:#000;
    classDef maint fill:#dcfce7,stroke:#15803d,color:#000;
    class IDEA,LIVE endpoint;
    class D discovery;
    class A1 bp;
    class A2 fe;
    class A3 be;
    class A4 conn;
    class A5 dep;
    class A6 maint;
```

### Agent Responsibilities

| # | Agent | Responsibility | Output |
| :---: | :--- | :--- | :--- |
| **0**| **AI Discovery**| Asks smart questions about your business goal, target audience, features, design preference & integrations. | Project Brief |
| **1**| **Blueprint**| Designs system architecture, database schema, API specification & tech stack. | Blueprint |
| **2**| **Frontend**| Builds UI components, pages, responsiveness & state management. | Frontend Code |
| **3**| **Backend**| Implements API development, business logic, database queries & authentication. | Backend Code |
| **4**| **Connect**| Integrates frontend with backend, wires API connections & data flow. | Integrated App |
| **5**| **Deploy**| Dockerizes, generates K8s manifests, deploys to cloud, sets up domain & SSL. | Live App |
| **6**| **Maintenance**| Monitors, fixes bugs, applies updates & security patches, boosts performance & SEO. | Always Optimized |

### The Pipeline in Detail

Each agent is a self-contained specialist with a clear **contract**: it consumes the previous agent's output, performs its stage, and emits a validated artifact for the next. Expand any stage below.

<details>
<summary><b> Stage 0 — AI Discovery Layer</b></summary>

> **Goal:**Translate a vague idea into a precise, machine-readable project brief.

| | |
| :--- | :--- |
| **Input**| A one-line idea in plain English (e.g. *"an online store for my bakery"*). |
| **Process**| Conducts a guided Q&A — business goal, target audience, required features, design preference, third-party integrations, and budget/scale expectations. |
| **Output**| **Project Brief**— a structured requirements document. |
| **Powered by**| Google Gemini (conversational reasoning). |

</details>

<details>
<summary><b> Stage 1 — Blueprint Agent</b></summary>

> **Goal:**Turn requirements into a concrete technical architecture.

| | |
| :--- | :--- |
| **Input**| Project Brief. |
| **Process**| Designs the system architecture, database schema (tables & relationships), API specification (endpoints & contracts), page inventory, and selects the tech stack. |
| **Output**| **Blueprint**— strict JSON: `{ app_name, description, database_tables, api_endpoints, frontend_pages, features }`. |
| **Implemented in**| [`app/agents/blueprint_agent.py`](API-Server/app/agents/blueprint_agent.py) → `create_blueprint()` |

</details>

<details>
<summary><b> Stage 2 — Frontend Agent</b></summary>

> **Goal:**Build the user-facing interface from the blueprint's page inventory.

| | |
| :--- | :--- |
| **Input**| Blueprint (pages, features, design preference). |
| **Process**| Generates reusable UI components, wires up pages & routing, ensures responsiveness across devices, and manages client-side state. |
| **Output**| **Frontend Code**— a Next.js / React application. |
| **Stack**| Next.js 16 · React 19 · Tailwind CSS 4. |

</details>

<details>
<summary><b> Stage 3 — Backend Agent</b></summary>

> **Goal:**Implement the server-side logic and data layer.

| | |
| :--- | :--- |
| **Input**| Blueprint (schema, API spec). |
| **Process**| Builds REST endpoints, encodes business logic, writes database queries via the ORM, and wires authentication & authorization. |
| **Output**| **Backend Code**— a FastAPI service with a persistent database. |
| **Stack**| FastAPI · SQLModel · JWT · TOTP 2FA. |

</details>

<details>
<summary><b> Stage 4 — Connect Agent</b></summary>

> **Goal:**Fuse the frontend and backend into one working application.

| | |
| :--- | :--- |
| **Input**| Frontend Code + Backend Code. |
| **Process**| Connects UI forms/actions to backend endpoints, aligns request/response contracts, configures CORS & auth flow, and validates end-to-end data flow. |
| **Output**| **Integrated App**— a full-stack application that runs locally. |

</details>

<details>
<summary><b> Stage 5 — Deploy Agent</b></summary>

> **Goal:**Ship the application to the public internet.

| | |
| :--- | :--- |
| **Input**| Integrated App. |
| **Process**| Containerizes services (Docker), generates orchestration manifests (K8s), provisions cloud infrastructure, and configures domain & SSL. |
| **Output**| **Live App**— reachable at a real URL over HTTPS. |

</details>

<details>
<summary><b> Stage 6 — Maintenance Agent</b></summary>

> **Goal:**Keep the live app healthy, secure, and discoverable — forever.

| | |
| :--- | :--- |
| **Input**| Live App. |
| **Process**| 24/7 monitoring, automated bug fixes, dependency & security patches, performance tuning, SEO optimization, and scheduled backups. |
| **Output**| **Always-Optimized App**— continuously improved in production. |

</details>

>  **Contract guarantee:**an agent's output only advances to the next stage after the **Boss Agent**signs off on all 8 quality checks (below). A failure loops the artifact back for revision — the pipeline never ships un-verified work.

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## Boss Agent — The Quality Gatekeeper

Every agent reports to the **Boss Agent**, the orchestrator that guarantees each output is *perfect* before the pipeline moves forward. **Every time an agent submits work, 8 quality checks run.**

```mermaid
flowchart TD
    SUBMIT["Agent Submits Output"] --> CHECKS

    subgraph CHECKS [8 Quality Checks]
        direction LR
        C1["① Code<br/>Compilation"]
        C2["② Static<br/>Analysis"]
        C3["③ Security<br/>Scan"]
        C4["④ Unit<br/>Tests"]
        C5["⑤ Integration<br/>Tests"]
        C6["⑥ Performance<br/>Tests"]
        C7["⑦ Container<br/>Build"]
        C8["⑧ Deployment<br/>Readiness"]
    end

    CHECKS --> GATE{All checks<br/>pass?}
    GATE -->| Yes| APPROVE["Boss Agent Approves →<br/>Next Agent Activated"]
    GATE -->| Any fails| FEEDBACK["Boss sends back<br/>feedback & fixes"]
    FEEDBACK --> REVISE["Agent Revises & Fixes"]
    REVISE --> SUBMIT

    classDef check fill:#e0e7ff,stroke:#4f46e5,color:#000;
    classDef pass fill:#bbf7d0,stroke:#16a34a,stroke-width:2px,color:#000;
    classDef fail fill:#fecaca,stroke:#dc2626,stroke-width:2px,color:#000;
    classDef gate fill:#fde68a,stroke:#d97706,stroke-width:2px,color:#000;
    class SUBMIT,C1,C2,C3,C4,C5,C6,C7,C8,REVISE check;
    class GATE gate;
    class APPROVE pass;
    class FEEDBACK fail;
```

> **The loop:**It checks → if OK, approve & move forward → if error, send back to fix → recheck → **until perfect.**

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## Your Journey — Idea to Live App

```mermaid
journey
    title From Idea to Always-Optimized Live Application
    section Discovery
      You have an idea: 5: You
      AI asks smart questions: 4: AI Discovery
      You review the plan & approve: 5: You
    section Build
      Agents build step-by-step: 4: Agents
      Boss runs 8 quality checks: 5: Boss Agent
    section Launch
      Deployed live to cloud: 5: Deploy Agent
      Monitored, maintained & SEO-optimized: 5: Maintenance Agent
      You get a production-ready app: 5: You
```

### What You Get (Outcome)

<table>
<tr>
<td width="33%" valign="top">

**Live Website**
- Live on Web
- Secure & Reliable
- Scalable
- Production Ready

</td>
<td width="33%" valign="top">

**Admin Dashboard**
- Users & Roles
- Orders & Data
- Reports & Analytics
- Real-time Insights

</td>
<td width="33%" valign="top">

**Maintained & SEO Optimized**
- 24/7 Monitoring
- Bug Fixes & Updates
- Security Patches
- Backups & Recovery

</td>
</tr>
</table>

> **100% Done For You**— No Coding · No Servers · No DevOps · No Stress

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## End-to-End User Workflow

Here is the **complete journey from a user's point of view**— from opening the site to owning a live, maintained application. Every step maps to a real part of the platform.

```mermaid
flowchart TD
    S1([User opens AakaarIO]) --> S2[Sign up / Log in]
    S2 --> S3{2FA enabled?}
    S3 -->|Yes| S4[Enter TOTP code]
    S3 -->|No| S5
    S4 --> S5[Receive JWT + trial credits]
    S5 --> S6[Describe your idea in plain English]
    S6 --> S7[AI Discovery asks smart questions]
    S7 --> S8[Blueprint generated<br/>tables · endpoints · pages · features]
    S8 --> S9{ Review the plan}
    S9 -->|Request changes| S6
    S9 -->|Approve| S10[Agents build step-by-step]
    S10 --> S11[Boss Agent runs 8 quality checks]
    S11 -->|Fails| S10
    S11 -->|Passes| S12[Deploy to cloud]
    S12 --> S13[Live app + admin dashboard]
    S13 --> S14[Maintenance Agent keeps it optimized]
    S14 --> S15([You own a production-ready product])

    classDef start fill:#fde68a,stroke:#d97706,stroke-width:2px,color:#000;
    classDef step fill:#dbeafe,stroke:#2563eb,color:#000;
    classDef decision fill:#fef3c7,stroke:#f59e0b,color:#000;
    classDef done fill:#bbf7d0,stroke:#16a34a,stroke-width:2px,color:#000;
    class S1,S15 start;
    class S2,S4,S5,S6,S7,S8,S10,S11,S12,S13,S14 step;
    class S3,S9 decision;
```

### Step-by-Step (What the User Actually Does)

| Step | User Action | What Happens Behind the Scenes | Endpoint |
| :---: | :--- | :--- | :--- |
| 1 | **Sign up**| Account created, `250` trial credits granted, password hashed. | `POST /auth/signup` |
| 2 | **Log in**| Credentials verified, JWT issued. | `POST /auth/login` |
| 3 | **Verify 2FA**| TOTP code checked to finalize the session. | `GET` / `POST /auth/2fa/<uid>` |
| 4 | **Describe idea**| Prompt sent to the platform with optional context. | `POST /generate` |
| 5 | **Get blueprint + code**| Blueprint Agent + Gemini return a structured plan and generated elements. | `POST /generate` |
| 6 | **Review & approve**| User inspects the plan; can refine and regenerate. | — |
| 7 | **Build → Deploy**| Agent pipeline builds, Boss Agent verifies, Deploy Agent ships. | *(roadmap)* |
| 8 | **Own & relax**| Live URL + dashboard delivered; Maintenance Agent takes over. | *(roadmap)* |

>  **Credits:**every new account starts with a **250-credit trial**so users can explore generation before upgrading.

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## AI Model Layer

AakaarIO is **model-agnostic**. A routing layer selects the right model for each task — speed vs. reasoning — and enforces **structured JSON output**so results are always machine-parseable.

```mermaid
flowchart LR
    REQ([Prompt + Context]) --> ROUTER{ Model Router}

    ROUTER -->|Speed / default| GEM[Google Gemini<br/>gemini-2.5-flash]
    ROUTER -->|Deep reasoning<br/>coming soon| CLA[Anthropic Claude]

    GEM --> CLEAN[JSON Cleaner<br/>strip markdown · parse]
    CLA -.-> CLEAN
    CLEAN --> OUT([Structured Output<br/>blueprint · code elements])

    classDef req fill:#fde68a,stroke:#d97706,stroke-width:2px,color:#000;
    classDef router fill:#fef3c7,stroke:#f59e0b,stroke-width:2px,color:#000;
    classDef gem fill:#dbeafe,stroke:#2563eb,color:#000;
    classDef cla fill:#fce7f3,stroke:#db2777,color:#000;
    classDef proc fill:#dcfce7,stroke:#16a34a,color:#000;
    class REQ,OUT req;
    class ROUTER router;
    class GEM gem;
    class CLA cla;
    class CLEAN,OUT proc;
```

| Model | Role | Status | Best For |
| :--- | :--- | :---: | :--- |
| **Google Gemini**(`gemini-2.5-flash`) | Primary generation engine | Active | Fast blueprint & code generation |
| **Anthropic Claude**| Advanced reasoning engine | Coming soon | Complex logic & nuanced architecture |

> All model responses pass through a **JSON cleaner**([`app/core/ai`](API-Server/app/core/ai/)) that strips markdown fences and guarantees a valid, structured payload — no brittle string parsing downstream.

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## Key Features

### Core Intelligence
| Feature | Description |
| :--- | :--- |
| **Multi-Model Support**| Seamless switching between **Google Gemini**(speed) and **Anthropic Claude**(reasoning). |
| **Blueprint Generation**| AI software-architect agent produces a structured project blueprint (tables, endpoints, pages, features). |
| **Structured Output**| JSON-enforced responses for consistent, reliable code parsing and file creation. |
| **Context-Aware**| AI understands project structure for context-aware code generation. |

### Developer Experience
| Feature | Description |
| :--- | :--- |
| **Modern UI**| Built with Next.js 16, React 19 & Tailwind CSS 4 for a fluid, responsive experience. |
| **Credit System**| Built-in usage metering with a trial credit allowance per account. |
| **One-Click Journey**| Describe → Review → Build → Deploy, orchestrated end-to-end. |

### Enterprise Security
- **Authentication:**JWT-based stateless auth with persistent session management.
- **2FA:**TOTP-based Two-Factor Authentication.
- **Hardening:**Rate limiting, CORS allow-listing, trusted-host enforcement & strict security headers (HSTS, X-Frame-Options, nosniff).

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## System Architecture

AakaarIO is two products joined by single sign-on: the **AakaarIO builder**(UI-Server + API-Server + workers) and **ORION CRM**(`Orion/`, its own services and database). The UI is a static site; every rule, price and permission is enforced by the API.

<div align="center">
<img src="./docs/diagrams/architecture.svg" alt="AakaarIO platform architecture: users, UI-Server, API-Server modules, AakaarIO database, lease-based workers, external providers, and the ORION CRM lane joined by a signed hand-off" width="100%" />
</div>

| Part | Runs as | Holds state? | Notes |
| :-- | :-- | :-- | :-- |
| **UI-Server**| Next.js static export (`output: 'export'`) | No | Served from any CDN. Talks to the API over JSON with a JWT. |
| **API-Server**| FastAPI, one or more processes | No (JWT auth) | Modules: auth & 2FA, agents (Boss · Blueprint · Backend · Frontend), billing, Deployer/Site Host, Maintenance & SEO, ORION bridge. |
| **Workers**| `python -m app.sitehost.worker`, `python -m app.maintenance.worker` | No | Claim jobs from the database with leases (see below). `inline` mode runs them inside the API for development. |
| **AakaarIO DB**| SQLite in development, Postgres for production | **Yes**| The single source of truth: users, billing ledger, deployments, jobs, audit. |
| **ORION CRM**| `Orion/apps/web` (Next.js) + `crm_api` / `databelt_api` (FastAPI) + Celery | Own Postgres, Redis, S3 | Separate bounded context. The only coupling to AakaarIO is the signed SSO hand-off. |
| **Providers**| Razorpay, Gemini/LLMs, Cloudflare DNS, Docker hosts, SMTP | n/a | Called from the API or workers. Razorpay calls back through a signed webhook. |

### Request Flow — Design Generation

```mermaid
sequenceDiagram
    autonumber
    participant U as  User (UI-Server)
    participant A as  API-Server (/generate)
    participant J as  JWT Verifier
    participant B as  Blueprint Agent
    participant G as  Gemini SDK

    U->>A: POST /generate (Bearer token + prompt)
    A->>J: Verify Bearer token
    J-->>A:  Valid payload
    A->>B: create_blueprint(prompt)
    B->>G: Generate structured blueprint (JSON)
    G-->>B: { app_name, tables, endpoints, pages, features }
    B-->>A: Blueprint
    A->>G: gemini_generate(prompt + context)
    G-->>A: Generated code elements
    A-->>U: 200 { blueprint, elements, user }
```

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## How the Integrations Work

### Purchase → entitlement (Razorpay)

Plans (Starter, Pro, Max), add-ons, renewals and extra credits all take one path. The browser sends **ids, never prices**; the server prices the order, Razorpay takes the payment, and nothing is granted until the server has re-fetched that payment from Razorpay.

<div align="center">
<img src="./docs/diagrams/purchase-flow.svg" alt="Sequence: browser creates an order, API prices it and creates a Razorpay order, customer pays, API verifies the signature and re-fetches the payment, the signed webhook is a safety net, and _fulfil grants exactly once" width="100%" />
</div>

- **Exactly once:**`/checkout/verify` and the webhook can land in either order. Both call `_fulfil()`, which grants only when it moves the order from `created` to `paid`.
- **Never trust the caller:**HMAC signatures on both paths, strict id formats, a re-fetch from Razorpay, an event-id de-dup table, and a key guard (live keys only with `APP_ENV=production`).
- **Plans:**a paid month adds a `billing_plan_terms` row and the plan's credits. Renewal opens 7 days before the end; an unrenewed plan has 3 days of grace, then returns to Start. **Max includes ORION CRM.**
- Runbook, test keys and go-live steps: [`docs/razorpay-payments.md`](docs/razorpay-payments.md).

### AakaarIO → ORION single sign-on

The ORION orb in the header opens the CRM with the same account and no second password.

<div align="center">
<img src="./docs/diagrams/orion-sso.svg" alt="Sequence: AakaarIO checks the plan, signs a 60-second Ed25519 token, passes it to ORION in the URL fragment, ORION verifies it with the public key, checks the jti once, provisions the workspace and returns ORION tokens" width="100%" />
</div>

- **Asymmetric keys:**AakaarIO signs with `ORION_SSO_PRIVATE_KEY`; ORION verifies with `ORION_AAKAARIO_SSO_PUBLIC_KEY`. A breach of ORION can't mint AakaarIO logins.
- **Short and single-use:**60-second expiry, a unique `jti` remembered in Redis, carried in the URL fragment so it never reaches server logs.
- **Idempotent provisioning:**one AakaarIO user always maps to one ORION workspace (`external_ref = aakaario:user:<uid>`).
- **Who gets in:**Max (ORION Basic), Enterprise and Ecosystem (ORION Pro), or ORION bought on its own (Basic ₹800 a month or ₹8,000 a year, Pro ₹1,800 or ₹18,000, GST included; `/workspace/orion-plan`). Decided by `checkout.orion_access()`.

### Durable background jobs

Long work (deploys, health checks, SEO audits) is a **row in the database**that any worker can claim. A crash or restart loses nothing, and two workers can never run the same job.

<div align="center">
<img src="./docs/diagrams/job-leases.svg" alt="Sequence: the API inserts a queued job, worker A claims it with an atomic update, worker B's claim gets zero rows, A heartbeats then crashes, the lease expires, B reclaims and finishes" width="100%" />
</div>

Used today by **Site Host**(`app/sitehost/worker.py`) and **Maintenance**(`app/maintenance/scheduler.py`). Boss Agent runs, repairs and notification emails still run on in-process threads; moving them onto this pattern is the first item in the scaling plan below.

### Running the whole stack locally

| Service | Command | Port |
| :-- | :-- | :-- |
| API-Server | `cd API-Server && uv run python main.py` (sets `ENVIRONMENT=local`; unset means production) | 8000 |
| UI-Server | `cd UI-Server && npm run dev` | 8080 |
| ORION data | `cd Orion && docker compose -f infrastructure/docker-compose.yml up -d postgres redis` | 5432, 6379 |
| ORION CRM API | `cd Orion && .venv/bin/python -m uvicorn apps.crm_api.main:app --reload --port 8100` | 8100 |
| ORION Data Belt API | `cd Orion && .venv/bin/python -m uvicorn apps.databelt_api.main:app --reload --port 8001` | 8001 |
| ORION web | `cd Orion/apps/web && npx next dev --port 3000` (Turbopack) | 3000 |

First-time ORION setup: `uv venv --python 3.12 .venv && uv pip install -e .`, `alembic upgrade head`, copy `.env.example` → `.env`, then `uv run python -m app.core.sso` in `API-Server` prints the keypair for both `.env` files. Set `ORION_WEB_URL=http://localhost:3000` in `API-Server/.env`.

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## Built to Scale: What We Keep, What We Change

We reviewed every part against one question: *can we run more copies of it without changing code?* The rule that follows: **no state in a server process.**State belongs in Postgres, Redis or object storage; everything else is a stateless box you can multiply.

<div align="center">
<img src="./docs/diagrams/target-architecture.svg" alt="Target architecture: CDN and edge proxy in front of N stateless API replicas and N workers, around Postgres with a read replica and pooler, Redis, object storage and observability, with ORION as a separate service joined by SSO" width="100%" />
</div>

| Area | Today | Verdict | What changes |
| :-- | :-- | :-- | :-- |
| UI | Static export | Keep | Serve from a CDN. |
| API | Stateless FastAPI, JWT | Keep | Run N replicas behind the edge proxy with `--proxy-headers`. |
| Rate limits | In-memory per process | **Fixed**| `RATE_LIMIT_STORAGE_URI=redis://…` shares one count across replicas (memory stays the default for one server). |
| Database | SQLite default; tables made by `create_all` at startup | Change | Postgres for every shared environment, **Alembic migrations**(`create_all` can't alter a column), PgBouncer, a read replica for reports. |
| Background work | Leases for Site Host and Maintenance; **threads**for Boss runs, repairs, emails | Change | One generic `jobs` table on the same lease pattern; nothing important on a thread. No new queue service until volume needs it. |
| Billing | Idempotent fulfil, signed webhooks, event de-dup | Keep | Add scheduled jobs: renewal reminders, monthly credit reset, daily Razorpay reconciliation. |
| Files | Site Host artifacts on the worker's disk | Change before a 2nd worker host | Object storage (S3/R2) with checksums. |
| ORION | Own services and DB, SSO-only coupling | Keep | Serve under one domain (`/crm`) through the edge proxy; scale its Celery workers on their own. |
| Secrets | `.env` files | Change for production | A secrets manager; live keys never in files, chat or git. |
| Observability | Logs per process | Add | Structured logs, metrics and traces; alerts on job age, failed payments and 5xx. |

The order of work and its exit gates live in [`docs/qa-release-readiness.md`](docs/qa-release-readiness.md) (Phase 1: durable jobs, Phase 2: Postgres concurrency, Phase 7: performance).

> Diagrams are generated: edit `docs/diagrams/build.py`, then run `python3 docs/diagrams/build.py`.

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## Technology Stack

<div align="center">

<img src="https://skillicons.dev/icons?i=nextjs,react,tailwind,python,fastapi,sqlite,githubactions,docker&theme=dark" alt="Tech stack" />

</div>

| Domain | Component | Technologies |
| :--- | :--- | :--- |
| **Frontend**| `UI-Server` | Next.js 16, React 19, Tailwind CSS 4, Nodemailer |
| **Backend**| `API-Server` | FastAPI, SQLModel (ORM), Starlette, SlowAPI (rate limiting), Passlib |
| **Intelligence**| Agent Layer | Python 3.13+, Google Gemini SDK, Anthropic Claude SDK, Pydantic |
| **Database**| Persistence | SQLite in development, Postgres for production (SQLModel) |
| **Security**| Auth | JWT, TOTP 2FA, Session Middleware, Trusted Host, Security Headers |
| **Payments**| Billing | Razorpay (Checkout.js, signed webhooks), server-side price book |
| **CRM**| `Orion/` | Next.js, FastAPI, Postgres 17 + pgvector, Redis, Celery, MinIO/S3 |
| **DevOps**| Infra | GitHub Actions (CI/CD), Discord Webhooks, Docker (Site Host workers, ORION stack) |

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## Project Structure

```bash
AakaarIO/
├──  UI-Server/                 # Next.js 16 frontend (App Router, static export)
│   ├── app/                      # File-based routes
│   │   ├── page.js               #   /                 landing page
│   │   ├── login/ signup/        #   auth (orbiting tech-logo animation)
│   │   ├── prompt-entry/         #   describe your app
│   │   ├── editor/               #   canvas editor + AI chat
│   │   ├── backend-generate/     #   backend file explorer
│   │   ├── admin/dashboard/      #   admin
│   │   ├── layout.js             #   root layout
│   │   └── globals.css           #   Tailwind v4 + landing styles (merged)
│   ├── components/
│   │   ├── landing/              #   marketing sections, simulators, UI
│   │   ├── common/               #   Header, Footer, modals, FileExplorer
│   │   └── ui/                   #   Button primitives
│   ├── hooks/                    # useInView, useParallax, useSmoothScroll...
│   ├── lib/
│   │   ├── api.js                #   backend base URL + endpoint paths
│   │   ├── navState.js           #   router-state bridge (see note below)
│   │   └── data.js constants.js  #   landing copy & theme data
│   ├── public/                   # Static assets (logo, backgrounds)
│   └── next.config.js            # output: 'export'
│
├──  API-Server/                # FastAPI backend
│   ├── app/
│   │   ├── agents/               #  Boss (Agent 0) · Blueprint · Backend · Frontend
│   │   ├── api/                  # Route handlers (user, design, orion bridge…)
│   │   ├── billing/              #  price book, credits, Razorpay checkout & webhooks
│   │   ├── sitehost/             #  Site Host deploys + lease-based worker
│   │   ├── maintenance/          #  health checks, SEO, repair crew + scheduler
│   │   ├── core/                 # Config, auth, JWT, SSO signer (sso.py)
│   │   │   └── ai/               # AI model integrations
│   │   ├── models/               # SQLModel DB models
│   │   └── cai.py                # FastAPI app factory & middleware
│   ├── tests/                    # pytest suite
│   ├── main.py                   # Uvicorn entry point
│   └── pyproject.toml
│
├──  Orion/                     # ORION CRM (own services, DB and README)
│   ├── apps/web/                 #   Next.js CRM · Data Belt UI (/sso landing)
│   ├── apps/crm_api/             #   FastAPI CRM API (AakaarIO SSO exchange)
│   ├── apps/databelt_api/        #   pipelines · warehouse · lakehouse
│   └── infrastructure/           #   docker compose: Postgres 17 + pgvector, Redis, MinIO
│
├──  docs/                      # runbooks (payments, QA tracker, deployer)
│   └── diagrams/                 #   animated SVGs + build.py that generates them
│
├──  deploy/ec2/                # deploy.sh (with auto-rollback), smoke tests, server setup
├── compose.yaml · compose.prod.yaml  # the production stack (Caddy + all services)
│
└── .github/
    ├── workflows/                # ci · deploy · release · pr-title
    ├── rulesets/main.json        # branch protection (applied on the Team plan)
    ├── dependabot.yml            # weekly minor/patch updates, one PR per area
    └── CODEOWNERS                # maintainers who review every PR
```

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## Quick Start Guide

### Prerequisites

- **Python**3.13+ (with [`uv`](https://github.com/astral-sh/uv))
- **Node.js**20.9+ (with `npm` or `pnpm`)
- A **Google Gemini API key**([get one here](https://ai.google.dev/))

### 1 Clone the Repository

```bash
git clone https://github.com/AakaarIO/AakaarIO_Web.git
cd AakaarIO_Web
```

### 2 Set Up the Backend (API-Server)

```bash
cd API-Server
uv sync                      # install dependencies
cp .env.example .env         # then edit .env with your credentials
uv run main.py               # starts on http://127.0.0.1:8000
```

### 3 Set Up the Frontend (UI-Server)

```bash
cd ../UI-Server
npm install
npm run dev                  # starts on http://localhost:8080
```

### 4 Launch 

| Service | URL |
| :--- | :--- |
| **Frontend**| http://localhost:8080 |
| **API**| http://127.0.0.1:8000 |
| **Health Check**| http://127.0.0.1:8000/api/status |

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## Configuration

Create a `.env` file inside `API-Server/` based on `.env.example`.

| Variable | Description | Example |
| :--- | :--- | :--- |
| `SECRET_KEY` | Secret used to sign JWTs & sessions | `openssl rand -hex 32` |
| `DATABASE_URI` | Database connection string | `sqlite:///./Database/database.db` |
| `GEMINI_API_KEY` | Google Gemini API key | `AIza...` |
| `APP_ENV` | `development` or `production` (live payment keys only in production) | `development` |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | Razorpay keys, see [`docs/razorpay-payments.md`](docs/razorpay-payments.md) | `rzp_test_...` |
| `ORION_SSO_PRIVATE_KEY` / `ORION_WEB_URL` | Signs the ORION hand-off; where ORION web runs | `http://localhost:3000` |
| `RATE_LIMIT_STORAGE_URI` | Shared rate-limit store when running several API replicas | `memory://` · `redis://localhost:6379/1` |
| `SITEHOST_WORKER` / `MAINT_WORKER` | `inline` (in the API) or `external` (separate worker processes) | `inline` |

>  **Never commit your `.env` file.**All `*.env` files are already git-ignored.

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## API Reference

Base URL (local): `http://127.0.0.1:8000`

### Authentication & Users

| Method | Endpoint | Description | Auth |
| :---: | :--- | :--- | :---: |
| `POST` | `/auth/signup` | Register a new user account | |
| `POST` | `/auth/login` | Authenticate and receive a JWT | |
| `GET` | `/auth/2fa/<uid>` | Initialize TOTP 2FA setup | |
| `POST` | `/auth/2fa/<uid>` | Verify 2FA code to finalize login | |

### Design Generation

| Method | Endpoint | Description | Auth |
| :---: | :--- | :--- | :---: |
| `POST` | `/generate` | Generate a blueprint + code from a prompt | (Bearer) |

### System

| Method | Endpoint | Description | Auth |
| :---: | :--- | :--- | :---: |
| `GET` | `/api/status` | Health check & system status | |

<details>
<summary><strong> Example: POST /generate</strong></summary>

**Request**
```http
POST /generate
Authorization: Bearer <your-jwt>
Content-Type: application/json

{
  "prompt": "Build me a CRM app",
  "context": "For a small real-estate agency"
}
```

**Response**
```json
{
  "message": "Design generated successfully",
  "blueprint": {
    "app_name": "CRM App",
    "description": "Manage leads and clients for a real-estate agency",
    "database_tables": ["users", "leads", "clients"],
    "api_endpoints": ["/leads", "/clients"],
    "frontend_pages": ["Dashboard", "Leads", "Clients"],
    "features": ["Lead tracking", "Client management"]
  },
  "elements": { "...": "generated code" },
  "user": { "uid": "..." }
}
```

</details>

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## Security

AakaarIO is built security-first:

- **Zero-Trust Input Validation**— strict schema validation via Pydantic models.
- **Credential Safety**— passwords are hashed (never stored in plain text).
- **Session Control**— signed session cookies & persistent session management.
- **Rate Limiting**— request throttling via SlowAPI to prevent abuse.
- **Network Hardening**— CORS allow-listing + Trusted-Host enforcement.
- **Security Headers**— HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, XSS protection.

> Found a vulnerability? Please **do not**open a public issue. Follow [SECURITY.md](SECURITY.md) to report it privately.

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## Roadmap

We are actively transforming AakaarIO into a fully hosted **PaaS (Platform as a Service)**.

| Phase | Feature | Status | Description |
| :--- | :--- | :---: | :--- |
| **1**| Backend Code Generation | In Progress | AI-driven FastAPI/Express backends, including DB schema design. |
| **2**| Full-Stack Integration | Planned | Automated wiring of frontend forms to generated backend APIs. |
| **3**| One-Click Hosting | Planned | Deploy generated apps to live URLs (subdomains). |
| **4**| Database Provisioning | Planned | Auto-provisioning of lightweight SQL instances per project. |
| **5**| Claude Model Support | Planned | Enable Anthropic Claude alongside Gemini for advanced reasoning. |

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## How Code Goes Live (CI/CD & Releases)

<p align="center"><img src="./docs/assets/readme/delivery.svg" alt="Delivery flow" width="100%" /></p>

```
branch → pull request → CI green + maintainer review → squash-merge to main → deploy to aakaario.com
```

| Workflow | Runs on | What it does |
| :--- | :--- | :--- |
| **CI**(`ci.yml`) | every PR | Tests and builds only the parts that changed (API, UI, Orion, Orion web, deploy scripts) plus a secret scan. The **CI passed**check must be green to merge. |
| **PR title**(`pr-title.yml`) | every PR | Title must be a [Conventional Commit](https://www.conventionalcommits.org/): `feat:`, `fix:`, `docs:`, `chore:`… |
| **Deploy to production**(`deploy.yml`) | merge to `main` | Runs CI again, sends the commit to the EC2 server, rebuilds with Docker Compose and smoke-tests. If the smoke test fails it rolls back by itself. Can also be run by hand (**deploy**or **rollback**) from the Actions tab. |
| **Release**(`release.yml`) | merge to `main` | Keeps a "release x.y.z" PR open with the changelog. Merging it tags the version and publishes a [GitHub Release](https://github.com/AakaarIO/AakaarIO_Web/releases). |
| **Dependabot**| weekly | One grouped PR per area with minor/patch updates. Major upgrades are done by hand as planned PRs. |

**Versions:**`feat:` bumps the minor version, `fix:` the patch. The current version is in [`version.txt`](version.txt) and the history in [`CHANGELOG.md`](CHANGELOG.md).

**Who can merge:**only the maintainers in [`CODEOWNERS`](.github/CODEOWNERS). Everyone else opens issues and PRs from a fork.

**Secrets:**real `.env` files never go in git; only `*.example` files are tracked. Production server secrets live in the GitHub `production` environment, which only `main` can use.

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## Working with AI Agents (Herdr)

We run several Claude Code agents side by side in [Herdr](https://herdr.dev) (workspace `AakaarIO`). Each agent has a name and its own pane:

| Agent | Role |
| :--- | :--- |
| `agent-1` | Planner: plans, reviews every diff, opens PRs, watches CI and deploys |
| `agent-2` | Builder: implements one clear task at a time and reports back |

```bash
herdr agent list                         # see agents and their state
herdr agent prompt agent-2 '<task>'      # hand a task to an agent
herdr agent read agent-2                 # read what it did
herdr agent wait agent-2                 # wait until it finishes
```

Agents follow the same rules as people: a branch and a PR for every change, never push to `main`, never commit `.env` files. Longer notes on the workflow are in [`docs/brain/agent-workflow.md`](docs/brain/agent-workflow.md).

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## Contributing

We welcome contributions of all kinds!  Nobody pushes to `main` directly: every change goes through a pull request that passes CI and is approved by a maintainer. Merging to `main` deploys the site automatically.

Read **[CONTRIBUTING.md](CONTRIBUTING.md)**before opening your first PR. Found a security issue? Follow [SECURITY.md](SECURITY.md) instead of opening an issue.

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## License

Distributed under the **MIT License**. See [`UI-Server/LICENSE`](UI-Server/LICENSE) for details.

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

<div align="center">

### The Power of AakaarIO

**Save Time**— Launch in days, not months &nbsp;•&nbsp; **Save Money**— No developers, no hidden costs
**High Quality**— Tested, secure & production-ready &nbsp;•&nbsp; **Always Maintained**— We handle updates & fixes

<br/>

**Your Idea. Our Technology. Success Together.**

Built with  by the **AakaarIO Team**

[Website](https://aakaario.com/) &nbsp;•&nbsp; [Contact](https://www.instagram.com/aakaar.io)

<sub> If you find this project useful, consider giving it a star!</sub>

<br/>

<!-- Animated waving orange-glow footer -->
<img src="https://capsule-render.vercel.app/api?type=waving&color=0:ff7a18,50:7a2e00,100:0a0a0a&reversal=true&height=130&section=footer&text=Your%20Idea.%20Our%20Technology.%20Success%20Together.&fontSize=17&fontColor=ffffff&fontAlignY=72&animation=fadeIn" alt="footer" width="100%" />

</div>

<img src="./docs/assets/readme/divider.svg" alt="" width="100%" />

## Frontend Routing Note

The frontend is a **Next.js App Router**app using **static export**
(`output: 'export'`), so it deploys to any static host and talks to the
FastAPI backend over client-side `fetch`.

One migration detail worth knowing: react-router let you pass data through a
navigation —

```js
navigate('/editor', { state: { generatedElements } })   // react-router
```

Next's App Router has no equivalent; `router.push()` carries no state. That
handoff now goes through `lib/navState.js`, which stores the payload in
`sessionStorage`:

```js
// app/prompt-entry/page.js
setNavState('editor', { mode: 'fullstack', elements, files, prompt });
router.push('/editor');

// app/editor/page.js
const [editorNavState] = React.useState(() => readNavState('editor'));
```

It survives a refresh and is scoped to the tab. If you add another
page-to-page handoff, use the same helper rather than query params — the
generated design payloads are far too large for a URL.
