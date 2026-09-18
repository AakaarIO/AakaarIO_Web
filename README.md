<div align="center">

<!-- Animated waving orange-glow header banner -->
<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0a0a0a,50:7a2e00,100:ff7a18&height=220&section=header&text=AakaarIO&fontSize=72&fontColor=ff8c1a&fontAlignY=34&desc=From%20Your%20Idea%20to%20Live%20Software&descSize=18&descAlignY=56&descColor=f0f0f0&animation=fadeIn" alt="AakaarIO" width="100%" />

<img src="./UI-Server/public/assets/logoA.png" alt="AakaarIO Logo" width="200" />

<!-- Animated typing tagline -->
<a href="https://quiet-pup-summary.ngrok-free.app/">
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

[![License](https://img.shields.io/badge/License-MIT-FF7A18?style=for-the-badge&labelColor=0a0a0a)](LICENSE)
[![Status](https://img.shields.io/badge/Status-Active_Development-FF7A18?style=for-the-badge&labelColor=0a0a0a)](#-roadmap)
[![PRs](https://img.shields.io/badge/PRs-Welcome-FF7A18?style=for-the-badge&labelColor=0a0a0a)](#-contributing)

<br/>

[**🌐 Live Demo**](https://quiet-pup-summary.ngrok-free.app/) &nbsp;•&nbsp; [**📖 Documentation**](#-table-of-contents) &nbsp;•&nbsp; [**🚀 Quick Start**](#-quick-start-guide) &nbsp;•&nbsp; [**📧 Contact**](https://www.instagram.com/aakaar.io)

</div>

---

## 🎯 What is AakaarIO?

**AakaarIO** is a full-stack platform that makes building software as easy as writing a message to a friend. You describe your idea in plain English, and a team of orchestrated **AI agents** designs, builds, connects, deploys, and maintains the application for you.

> **Our Mission:** Make web application building accessible to everyone. No prior technical knowledge required — all you need is English to explain your idea.

### 👥 Who is it for?

| Persona | The Problem We Solve |
| :--- | :--- |
| 🚀 **Startup Founders** | *"I want to build my product fast without a technical team."* |
| 🏢 **Business Owners** | *"I want to automate my operations and manage everything easily."* |
| 🧑‍💻 **Agencies & Freelancers** | *"I want to deliver projects faster for my clients and scale my service."* |

---

## 📑 Table of Contents

- [🎯 What is AakaarIO?](#-what-is-aakaario)
- [🤖 The AI Agent Pipeline](#-the-ai-agent-pipeline)
- [🧠 Boss Agent — The Quality Gatekeeper](#-boss-agent--the-quality-gatekeeper)
- [🗺️ Your Journey — Idea to Live App](#️-your-journey--idea-to-live-app)
- [🧭 End-to-End User Workflow](#-end-to-end-user-workflow)
- [🧠 AI Model Layer](#-ai-model-layer)
- [✨ Key Features](#-key-features)
- [🏗️ System Architecture](#️-system-architecture)
- [🛠️ Technology Stack](#️-technology-stack)
- [📂 Project Structure](#-project-structure)
- [🚀 Quick Start Guide](#-quick-start-guide)
- [🔧 Configuration](#-configuration)
- [📚 API Reference](#-api-reference)
- [🔒 Security](#-security)
- [🔮 Roadmap](#-roadmap)
- [🤝 Contributing](#-contributing)
- [📄 License](#-license)

---

## 🤖 The AI Agent Pipeline

At the heart of AakaarIO is a pipeline of **specialized agents**, each an expert at one stage of software delivery. **One agent works at a time**, and each hands its output to the next only after it passes quality control.

```mermaid
flowchart LR
    IDEA([💡 Your Idea]) --> D

    subgraph PIPE [THE AI AGENT EXECUTION PIPELINE · One Agent Works at a Time]
        direction LR
        D["🤖 <b>0 · AI Discovery</b><br/>Asks smart questions<br/>about your business"]
        A1["📐 <b>1 · Blueprint Agent</b><br/>System architecture<br/>DB schema · API spec"]
        A2["🎨 <b>2 · Frontend Agent</b><br/>UI components<br/>Pages · State"]
        A3["⚙️ <b>3 · Backend Agent</b><br/>API dev · Business logic<br/>DB queries · Auth"]
        A4["🔗 <b>4 · Connect Agent</b><br/>Integrate FE + BE<br/>API connection"]
        A5["☁️ <b>5 · Deploy Agent</b><br/>Dockerize · Cloud<br/>Domain · SSL"]
        A6["🛡️ <b>6 · Maintenance Agent</b><br/>Monitor · Bug fixes<br/>SEO · Backups"]

        D --> A1 --> A2 --> A3 --> A4 --> A5 --> A6
    end

    A6 --> LIVE([🌐 Live, Optimized App])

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

### 📋 Agent Responsibilities

| # | Agent | Responsibility | Output |
| :---: | :--- | :--- | :--- |
| **0** | 🤖 **AI Discovery** | Asks smart questions about your business goal, target audience, features, design preference & integrations. | Project Brief |
| **1** | 📐 **Blueprint** | Designs system architecture, database schema, API specification & tech stack. | Blueprint |
| **2** | 🎨 **Frontend** | Builds UI components, pages, responsiveness & state management. | Frontend Code |
| **3** | ⚙️ **Backend** | Implements API development, business logic, database queries & authentication. | Backend Code |
| **4** | 🔗 **Connect** | Integrates frontend with backend, wires API connections & data flow. | Integrated App |
| **5** | ☁️ **Deploy** | Dockerizes, generates K8s manifests, deploys to cloud, sets up domain & SSL. | Live App |
| **6** | 🛡️ **Maintenance** | Monitors, fixes bugs, applies updates & security patches, boosts performance & SEO. | Always Optimized |

### 🔬 The Pipeline in Detail

Each agent is a self-contained specialist with a clear **contract**: it consumes the previous agent's output, performs its stage, and emits a validated artifact for the next. Expand any stage below.

<details>
<summary><b>🤖 Stage 0 — AI Discovery Layer</b></summary>

> **Goal:** Translate a vague idea into a precise, machine-readable project brief.

| | |
| :--- | :--- |
| **Input** | A one-line idea in plain English (e.g. *"an online store for my bakery"*). |
| **Process** | Conducts a guided Q&A — business goal, target audience, required features, design preference, third-party integrations, and budget/scale expectations. |
| **Output** | 📄 **Project Brief** — a structured requirements document. |
| **Powered by** | Google Gemini (conversational reasoning). |

</details>

<details>
<summary><b>📐 Stage 1 — Blueprint Agent</b></summary>

> **Goal:** Turn requirements into a concrete technical architecture.

| | |
| :--- | :--- |
| **Input** | Project Brief. |
| **Process** | Designs the system architecture, database schema (tables & relationships), API specification (endpoints & contracts), page inventory, and selects the tech stack. |
| **Output** | 📐 **Blueprint** — strict JSON: `{ app_name, description, database_tables, api_endpoints, frontend_pages, features }`. |
| **Implemented in** | [`app/agents/blueprint_agent.py`](API-Server/app/agents/blueprint_agent.py) → `create_blueprint()` |

</details>

<details>
<summary><b>🎨 Stage 2 — Frontend Agent</b></summary>

> **Goal:** Build the user-facing interface from the blueprint's page inventory.

| | |
| :--- | :--- |
| **Input** | Blueprint (pages, features, design preference). |
| **Process** | Generates reusable UI components, wires up pages & routing, ensures responsiveness across devices, and manages client-side state. |
| **Output** | 🎨 **Frontend Code** — a Next.js / React application. |
| **Stack** | Next.js 16 · React 19 · Tailwind CSS 4. |

</details>

<details>
<summary><b>⚙️ Stage 3 — Backend Agent</b></summary>

> **Goal:** Implement the server-side logic and data layer.

| | |
| :--- | :--- |
| **Input** | Blueprint (schema, API spec). |
| **Process** | Builds REST endpoints, encodes business logic, writes database queries via the ORM, and wires authentication & authorization. |
| **Output** | ⚙️ **Backend Code** — a FastAPI service with a persistent database. |
| **Stack** | FastAPI · SQLModel · JWT · TOTP 2FA. |

</details>

<details>
<summary><b>🔗 Stage 4 — Connect Agent</b></summary>

> **Goal:** Fuse the frontend and backend into one working application.

| | |
| :--- | :--- |
| **Input** | Frontend Code + Backend Code. |
| **Process** | Connects UI forms/actions to backend endpoints, aligns request/response contracts, configures CORS & auth flow, and validates end-to-end data flow. |
| **Output** | 🔗 **Integrated App** — a full-stack application that runs locally. |

</details>

<details>
<summary><b>☁️ Stage 5 — Deploy Agent</b></summary>

> **Goal:** Ship the application to the public internet.

| | |
| :--- | :--- |
| **Input** | Integrated App. |
| **Process** | Containerizes services (Docker), generates orchestration manifests (K8s), provisions cloud infrastructure, and configures domain & SSL. |
| **Output** | ☁️ **Live App** — reachable at a real URL over HTTPS. |

</details>

<details>
<summary><b>🛡️ Stage 6 — Maintenance Agent</b></summary>

> **Goal:** Keep the live app healthy, secure, and discoverable — forever.

| | |
| :--- | :--- |
| **Input** | Live App. |
| **Process** | 24/7 monitoring, automated bug fixes, dependency & security patches, performance tuning, SEO optimization, and scheduled backups. |
| **Output** | 🛡️ **Always-Optimized App** — continuously improved in production. |

</details>

> ⛓️ **Contract guarantee:** an agent's output only advances to the next stage after the **Boss Agent** signs off on all 8 quality checks (below). A failure loops the artifact back for revision — the pipeline never ships un-verified work.

---

## 🧠 Boss Agent — The Quality Gatekeeper

Every agent reports to the **Boss Agent**, the orchestrator that guarantees each output is *perfect* before the pipeline moves forward. **Every time an agent submits work, 8 quality checks run.**

```mermaid
flowchart TD
    SUBMIT["📥 Agent Submits Output"] --> CHECKS

    subgraph CHECKS [🛂 8 Quality Checks]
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
    GATE -->|✅ Yes| APPROVE["Boss Agent Approves →<br/>Next Agent Activated"]
    GATE -->|❌ Any fails| FEEDBACK["Boss sends back<br/>feedback & fixes"]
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

> **The loop:** It checks → if OK, approve & move forward → if error, send back to fix → recheck → **until perfect.**

---

## 🗺️ Your Journey — Idea to Live App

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

### 🎁 What You Get (Outcome)

<table>
<tr>
<td width="33%" valign="top">

**🌐 Live Website**
- Live on Web
- Secure & Reliable
- Scalable
- Production Ready

</td>
<td width="33%" valign="top">

**📊 Admin Dashboard**
- Users & Roles
- Orders & Data
- Reports & Analytics
- Real-time Insights

</td>
<td width="33%" valign="top">

**🔍 Maintained & SEO Optimized**
- 24/7 Monitoring
- Bug Fixes & Updates
- Security Patches
- Backups & Recovery

</td>
</tr>
</table>

> **✅ 100% Done For You** — No Coding · No Servers · No DevOps · No Stress

---

## 🧭 End-to-End User Workflow

Here is the **complete journey from a user's point of view** — from opening the site to owning a live, maintained application. Every step maps to a real part of the platform.

```mermaid
flowchart TD
    S1([👤 User opens AakaarIO]) --> S2[📝 Sign up / Log in]
    S2 --> S3{2FA enabled?}
    S3 -->|Yes| S4[🔐 Enter TOTP code]
    S3 -->|No| S5
    S4 --> S5[🎟️ Receive JWT + trial credits]
    S5 --> S6[💬 Describe your idea in plain English]
    S6 --> S7[🤖 AI Discovery asks smart questions]
    S7 --> S8[📐 Blueprint generated<br/>tables · endpoints · pages · features]
    S8 --> S9{👀 Review the plan}
    S9 -->|Request changes| S6
    S9 -->|Approve| S10[⚙️ Agents build step-by-step]
    S10 --> S11[🛂 Boss Agent runs 8 quality checks]
    S11 -->|Fails| S10
    S11 -->|Passes| S12[☁️ Deploy to cloud]
    S12 --> S13[🌐 Live app + admin dashboard]
    S13 --> S14[🛡️ Maintenance Agent keeps it optimized]
    S14 --> S15([🎉 You own a production-ready product])

    classDef start fill:#fde68a,stroke:#d97706,stroke-width:2px,color:#000;
    classDef step fill:#dbeafe,stroke:#2563eb,color:#000;
    classDef decision fill:#fef3c7,stroke:#f59e0b,color:#000;
    classDef done fill:#bbf7d0,stroke:#16a34a,stroke-width:2px,color:#000;
    class S1,S15 start;
    class S2,S4,S5,S6,S7,S8,S10,S11,S12,S13,S14 step;
    class S3,S9 decision;
```

### 🔢 Step-by-Step (What the User Actually Does)

| Step | User Action | What Happens Behind the Scenes | Endpoint |
| :---: | :--- | :--- | :--- |
| 1 | **Sign up** | Account created, `250` trial credits granted, password hashed. | `POST /auth/signup` |
| 2 | **Log in** | Credentials verified, JWT issued. | `POST /auth/login` |
| 3 | **Verify 2FA** | TOTP code checked to finalize the session. | `GET` / `POST /auth/2fa/<uid>` |
| 4 | **Describe idea** | Prompt sent to the platform with optional context. | `POST /generate` |
| 5 | **Get blueprint + code** | Blueprint Agent + Gemini return a structured plan and generated elements. | `POST /generate` |
| 6 | **Review & approve** | User inspects the plan; can refine and regenerate. | — |
| 7 | **Build → Deploy** | Agent pipeline builds, Boss Agent verifies, Deploy Agent ships. | *(roadmap)* |
| 8 | **Own & relax** | Live URL + dashboard delivered; Maintenance Agent takes over. | *(roadmap)* |

> 💡 **Credits:** every new account starts with a **250-credit trial** so users can explore generation before upgrading.

---

## 🧠 AI Model Layer

AakaarIO is **model-agnostic**. A routing layer selects the right model for each task — speed vs. reasoning — and enforces **structured JSON output** so results are always machine-parseable.

```mermaid
flowchart LR
    REQ([📝 Prompt + Context]) --> ROUTER{🧠 Model Router}

    ROUTER -->|Speed / default| GEM[⚡ Google Gemini<br/>gemini-2.5-flash]
    ROUTER -->|Deep reasoning<br/>coming soon| CLA[🧩 Anthropic Claude]

    GEM --> CLEAN[🧹 JSON Cleaner<br/>strip markdown · parse]
    CLA -.-> CLEAN
    CLEAN --> OUT([📦 Structured Output<br/>blueprint · code elements])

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
| ⚡ **Google Gemini** (`gemini-2.5-flash`) | Primary generation engine | ✅ Active | Fast blueprint & code generation |
| 🧩 **Anthropic Claude** | Advanced reasoning engine | 🚧 Coming soon | Complex logic & nuanced architecture |

> All model responses pass through a **JSON cleaner** ([`app/core/ai`](API-Server/app/core/ai/)) that strips markdown fences and guarantees a valid, structured payload — no brittle string parsing downstream.

---

## ✨ Key Features

### 🧠 Core Intelligence
| Feature | Description |
| :--- | :--- |
| **Multi-Model Support** | Seamless switching between **Google Gemini** (speed) and **Anthropic Claude** (reasoning). |
| **Blueprint Generation** | AI software-architect agent produces a structured project blueprint (tables, endpoints, pages, features). |
| **Structured Output** | JSON-enforced responses for consistent, reliable code parsing and file creation. |
| **Context-Aware** | AI understands project structure for context-aware code generation. |

### 💻 Developer Experience
| Feature | Description |
| :--- | :--- |
| **Modern UI** | Built with Next.js 16, React 19 & Tailwind CSS 4 for a fluid, responsive experience. |
| **Credit System** | Built-in usage metering with a trial credit allowance per account. |
| **One-Click Journey** | Describe → Review → Build → Deploy, orchestrated end-to-end. |

### 🛡️ Enterprise Security
- **Authentication:** JWT-based stateless auth with persistent session management.
- **2FA:** TOTP-based Two-Factor Authentication.
- **Hardening:** Rate limiting, CORS allow-listing, trusted-host enforcement & strict security headers (HSTS, X-Frame-Options, nosniff).

---

## 🏗️ System Architecture

AakaarIO follows a **microservices-inspired**, three-tier architecture that separates concerns between the **UI**, **Business Logic / API**, and **AI Processing**.

### System Topology

```mermaid
flowchart LR
    subgraph Client [🖥️ Client Layer]
        UI["<b>UI-Server</b><br/>Next.js 16 · React 19<br/>Tailwind CSS 4"]
    end

    subgraph Edge [🔐 Security Middleware]
        MW["CORS · TrustedHost<br/>Sessions · Rate Limiting<br/>Security Headers"]
    end

    subgraph Backend [⚙️ API Layer]
        API["<b>API-Server</b><br/>FastAPI · SQLModel"]
        AUTH["Auth &amp; 2FA<br/>JWT · TOTP"]
        AGENTS["🤖 Agent Layer<br/>Blueprint · Codegen"]
    end

    subgraph Intelligence [🧠 AI Layer]
        GEM["Google Gemini SDK"]
        CLA["Anthropic Claude SDK<br/><i>(coming soon)</i>"]
    end

    DB[("🗄️ SQLite<br/>(SQLModel ORM)")]

    UI -- "HTTP / JSON" --> MW --> API
    API --> AUTH
    API --> AGENTS
    AGENTS --> GEM
    AGENTS -.-> CLA
    AUTH --> DB
    API --> DB

    classDef client fill:#dbeafe,stroke:#2563eb,color:#000;
    classDef edge fill:#fef3c7,stroke:#d97706,color:#000;
    classDef api fill:#dcfce7,stroke:#16a34a,color:#000;
    classDef ai fill:#fce7f3,stroke:#db2777,color:#000;
    classDef db fill:#ede9fe,stroke:#7c3aed,color:#000;
    class UI client;
    class MW edge;
    class API,AUTH,AGENTS api;
    class GEM,CLA ai;
    class DB db;
```

### Request Flow — Design Generation

```mermaid
sequenceDiagram
    autonumber
    participant U as 🧑 User (UI-Server)
    participant A as ⚙️ API-Server (/generate)
    participant J as 🔐 JWT Verifier
    participant B as 📐 Blueprint Agent
    participant G as 🧠 Gemini SDK

    U->>A: POST /generate (Bearer token + prompt)
    A->>J: Verify Bearer token
    J-->>A: ✅ Valid payload
    A->>B: create_blueprint(prompt)
    B->>G: Generate structured blueprint (JSON)
    G-->>B: { app_name, tables, endpoints, pages, features }
    B-->>A: Blueprint
    A->>G: gemini_generate(prompt + context)
    G-->>A: Generated code elements
    A-->>U: 200 { blueprint, elements, user }
```

---

## 🛠️ Technology Stack

<div align="center">

<img src="https://skillicons.dev/icons?i=nextjs,react,tailwind,python,fastapi,sqlite,githubactions,docker&theme=dark" alt="Tech stack" />

</div>

| Domain | Component | Technologies |
| :--- | :--- | :--- |
| **Frontend** | `UI-Server` | Next.js 16, React 19, Tailwind CSS 4, Nodemailer |
| **Backend** | `API-Server` | FastAPI, SQLModel (ORM), Starlette, SlowAPI (rate limiting), Passlib |
| **Intelligence** | Agent Layer | Python 3.13+, Google Gemini SDK, Anthropic Claude SDK, Pydantic |
| **Database** | Persistence | SQLite (via SQLModel) |
| **Security** | Auth | JWT, TOTP 2FA, Session Middleware, Trusted Host, Security Headers |
| **DevOps** | Infra | GitHub Actions (CI/CD), Discord Webhooks, Docker *(planned)* |

---

## 📂 Project Structure

```bash
AakaarIO/
├── 🌐 UI-Server/                 # Next.js 16 frontend (App Router, static export)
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
├── 🔧 API-Server/                # FastAPI backend
│   ├── app/
│   │   ├── agents/               # 🤖 Boss (Agent 0) + Blueprint (Agent 1)
│   │   ├── api/                  # Route handlers (user, design)
│   │   ├── core/                 # Config, auth, JWT utils
│   │   │   └── ai/               # AI model integrations (Gemini/Claude)
│   │   ├── forms/                # Pydantic request schemas
│   │   ├── models/               # SQLModel DB models (User, Token, Prompts)
│   │   └── cai.py                # FastAPI app factory & middleware
│   ├── main.py                   # Uvicorn entry point
│   └── pyproject.toml
│
└── .github/workflows/            # CI/CD pipelines
```

---

## 🚀 Quick Start Guide

### Prerequisites

- **Python** 3.13+ (with [`uv`](https://github.com/astral-sh/uv))
- **Node.js** 20.9+ (with `npm` or `pnpm`)
- A **Google Gemini API key** ([get one here](https://ai.google.dev/))

### 1️⃣ Clone the Repository

```bash
git clone https://github.com/ShrebaN17/Aakaar.Io-main.git
cd Aakaar.Io-main
```

### 2️⃣ Set Up the Backend (API-Server)

```bash
cd API-Server
uv sync                      # install dependencies
cp .env.example .env         # then edit .env with your credentials
uv run main.py               # starts on http://127.0.0.1:8000
```

### 3️⃣ Set Up the Frontend (UI-Server)

```bash
cd ../UI-Server
npm install
npm run dev                  # starts on http://localhost:8080
```

### 4️⃣ Launch 🎉

| Service | URL |
| :--- | :--- |
| 🌐 **Frontend** | http://localhost:8080 |
| ⚙️ **API** | http://127.0.0.1:8000 |
| ❤️ **Health Check** | http://127.0.0.1:8000/api/status |

---

## 🔧 Configuration

Create a `.env` file inside `API-Server/` based on `.env.example`.

| Variable | Description | Example |
| :--- | :--- | :--- |
| `SECRET_KEY` | Secret used to sign JWTs & sessions | `openssl rand -hex 32` |
| `DATABASE_URI` | Database connection string | `sqlite:///./Database/database.db` |
| `GEMINI_API_KEY` | Google Gemini API key | `AIza...` |

> 🔒 **Never commit your `.env` file.** All `*.env` files are already git-ignored.

---

## 📚 API Reference

Base URL (local): `http://127.0.0.1:8000`

### 🔐 Authentication & Users

| Method | Endpoint | Description | Auth |
| :---: | :--- | :--- | :---: |
| `POST` | `/auth/signup` | Register a new user account | ❌ |
| `POST` | `/auth/login` | Authenticate and receive a JWT | ❌ |
| `GET` | `/auth/2fa/<uid>` | Initialize TOTP 2FA setup | ✅ |
| `POST` | `/auth/2fa/<uid>` | Verify 2FA code to finalize login | ✅ |

### 🎨 Design Generation

| Method | Endpoint | Description | Auth |
| :---: | :--- | :--- | :---: |
| `POST` | `/generate` | Generate a blueprint + code from a prompt | ✅ (Bearer) |

### ❤️ System

| Method | Endpoint | Description | Auth |
| :---: | :--- | :--- | :---: |
| `GET` | `/api/status` | Health check & system status | ❌ |

<details>
<summary><strong>👇 Example: POST /generate</strong></summary>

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

---

## 🔒 Security

AakaarIO is built security-first:

- 🛡️ **Zero-Trust Input Validation** — strict schema validation via Pydantic models.
- 🔑 **Credential Safety** — passwords are hashed (never stored in plain text).
- 🍪 **Session Control** — signed session cookies & persistent session management.
- 🚦 **Rate Limiting** — request throttling via SlowAPI to prevent abuse.
- 🌐 **Network Hardening** — CORS allow-listing + Trusted-Host enforcement.
- 📋 **Security Headers** — HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, XSS protection.

> Found a vulnerability? Please **do not** open a public issue — contact the team privately via the links below.

---

## 🔮 Roadmap

We are actively transforming AakaarIO into a fully hosted **PaaS (Platform as a Service)**.

| Phase | Feature | Status | Description |
| :--- | :--- | :---: | :--- |
| **1** | Backend Code Generation | 🚧 In Progress | AI-driven FastAPI/Express backends, including DB schema design. |
| **2** | Full-Stack Integration | 📅 Planned | Automated wiring of frontend forms to generated backend APIs. |
| **3** | One-Click Hosting | 📅 Planned | Deploy generated apps to live URLs (subdomains). |
| **4** | Database Provisioning | 📅 Planned | Auto-provisioning of lightweight SQL instances per project. |
| **5** | Claude Model Support | 📅 Planned | Enable Anthropic Claude alongside Gemini for advanced reasoning. |

---

## 🤝 Contributing

We welcome contributions of all kinds! 🎉

1. **Fork** the repository
2. **Create** a feature branch: `git checkout -b feature/amazing-feature`
3. **Commit** your changes: `git commit -m "Add amazing feature"`
4. **Push** to the branch: `git push origin feature/amazing-feature`
5. **Open** a Pull Request

Please keep PRs focused, write clear commit messages, and update docs where relevant.

---

## 📄 License

Distributed under the **MIT License**. See [`LICENSE`](LICENSE) for details.

---

<div align="center">

### ⚡ The Power of AakaarIO

**Save Time** — Launch in days, not months &nbsp;•&nbsp; **Save Money** — No developers, no hidden costs
**High Quality** — Tested, secure & production-ready &nbsp;•&nbsp; **Always Maintained** — We handle updates & fixes

<br/>

**Your Idea. Our Technology. Success Together.**

Built with ❤️ by the **AakaarIO Team**

[🌐 Website](https://quiet-pup-summary.ngrok-free.app/) &nbsp;•&nbsp; [📧 Contact](https://www.instagram.com/aakaar.io)

<sub>⭐ If you find this project useful, consider giving it a star!</sub>

<br/>

<!-- Animated waving orange-glow footer -->
<img src="https://capsule-render.vercel.app/api?type=waving&color=0:ff7a18,50:7a2e00,100:0a0a0a&reversal=true&height=130&section=footer&text=Your%20Idea.%20Our%20Technology.%20Success%20Together.&fontSize=17&fontColor=ffffff&fontAlignY=72&animation=fadeIn" alt="footer" width="100%" />

</div>

---

## 🔀 Frontend Routing Note

The frontend is a **Next.js App Router** app using **static export**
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
