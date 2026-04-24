<p align="center">

# 🎨 AakaarIO

> **Transform Ideas into Code with AI-Powered Intelligence**

[![Next.js](https://img.shields.io/badge/Frontend-Next.js_15-black?logo=next.js)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688?logo=fastapi)](https://fastapi.tiangolo.com/)
[![Python](https://img.shields.io/badge/AI_Engine-Python_3.13+-3776AB?logo=python)](https://www.python.org/)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

**AakaarIO** is a comprehensive full-stack platform that leverages cutting-edge AI models to generate, edit, and manage code projects. Built with modern web technologies, it provides an intuitive interface for developers to harness the power of AI in their development workflow.

This platform is being developed keeping non-tech users in focus. We are trying to make the concept of web app/site building as easy as writing a message to your friend. No prior tech knowledge is required to use this platform. All you need is english to write/explain your idea to us.
</p>


---

## 📑 Table of Contents
- [✨ Key Features](#-key-features)
- [🔮 Future Roadmap](#-future-roadmap)
- [🏗️ Architecture & Tech Stack](#-architecture-tech-stack)
- [🚀 Quick Start Guide](#-quick-start-guide)
- [🔧 Configuration](#-configuration)
- [📚 API Reference](#-api-reference)
- [🔒 Security](#-security)
- [🤝 Contributing](#-contributing)

---

## ✨ Key Features

### 🧠 Core Intelligence
| Feature | Description |
| :--- | :--- |
| **Multi-Model Support** | Seamless switching between **Google Gemini** (Speed) and **Anthropic Claude** (Reasoning). |
| **Smart Context** | AI understands project structure for context-aware code generation. |
| **Structured Output** | JSON-enforced responses for consistent code parsing and file creation. |

### 💻 Developer Experience
| Feature | Description |
| :--- | :--- |
| **Advanced Editor** | Real-time syntax highlighting, multi-language support, and file management. |
| **Project Export** | One-click ZIP compression to export your generated projects. |
| **Interactive UI** | Built with Next.js 15, Framer Motion, and Tailwind CSS for a fluid experience. |

### 🛡️ Enterprise Security
* **Authentication:** JWT-based stateless auth with persistent session management.
* **2FA:** TOTP-based Two-Factor Authentication with QR code generation.
* **Protection:** Rate limiting, CSRF protection, and secure password hashing (Argon2).

---

## 🔮 Future Roadmap

We are actively working on transforming AakaarIO into a fully hosted PaaS (Platform as a Service).

| Phase | Feature | Status | Description |
| :--- | :--- | :---: | :--- |
| **Phase 1** | **Backend Code Generation** | 🚧 | AI-driven generation of FastAPI/Express backends including database schema design. |
| **Phase 2** | **Full-Stack Integration** | 📅 | Automated wiring of frontend forms to generated backend APIs. |
| **Phase 3** | **Web-App Hosting** | 📅 | One-click deployment of generated applications to live URLs (subdomains). |
| **Phase 4** | **Database Provisioning** | 📅 | Auto-provisioning of lightweight SQL instances for user projects. |

---

## 🏗️ Architecture & Tech Stack

AakaarIO follows a microservices-inspired architecture to separate concerns between UI, Business Logic, and AI Processing.

### System Topology
```mermaid
graph LR
    A[UI-Server] -- HTTP/JSON --> B[API-Server]
    B -- Async/Internal --> C[AI-Server]
    B -- SQLModel --> D[(SQLite DB)]
```

### Technology Stack

| Domain | Component | Technology Details |
| --- | --- | --- |
| **Frontend** | **UI-Server** | Next.js 15, Tailwind CSS 4.x, Framer Motion, Lucide React, Radix UI |
| **Backend** | **API-Server** | FastAPI, SQLModel (ORM), Passlib (Auth), Starlette Sessions |
| **Intelligence** | **AI-Server** | Python 3.13+, Google Gemini SDK, Anthropic Claude SDK, Pydantic |
| **DevOps** | **Infra** | GitHub Actions (CI/CD), Docker (Planned), Discord Webhooks |

### Directory Structure

```bash
AakaarIO/
├── 🌐 UI-Server/     # Next.js frontend with modern UI components
├── 🔧 API-Server/    # FastAPI backend with authentication & user management
└── 🧠 AI-Server/     # AI model integration and code generation (Planned)

```

---

## 🚀 Quick Start Guide

### Prerequisites

* **Python:** 3.13+ (with uv)
* **Node.js:** 18+ (with npm, pnpm, or yarn)

### Installation Steps

1. **Clone the Repository**
```bash
git clone https://github.com/arman29-dev/AakaarIO.git
cd AakaarIO
```


2. **Setup Backend (API-Server)**
```bash
cd API-Server
uv sync
cp .env.example .env # Edit .env with your credentials
uv run main.py
```


3. **Setup Intelligence (AI-Server)**
```bash
# This component is currently integrated into the API-Server logic 
# or maintained in a separate repository.
```


4. **Setup Frontend (UI-Server)**
```bash
cd ../UI-Server
pnpm install
pnpm run dev
```


5. **Launch**
* Frontend: `http://localhost:3000`
* API: `http://127.0.0.1:8000`



---

## 🔧 Configuration

Ensure your `.env` files are configured correctly in their respective directories.

<details>
<summary><strong>👇 Click to view Environment Variable Details</strong></summary>

### API-Server (`API-Server/.env`)

| Variable | Description | Example |
| --- | --- | --- |
| `SECRET_KEY` | Key for signing JWT tokens | `openssl rand -hex 32` |
| `DATABASE_URL` | Connection string for DB | `sqlite:///./app.db` |

### AI-Server (`AI-Server/.env`)

| Variable | Description | Required |
| --- | --- | --- |
| `GEMINI_API_KEY` | Google Gemini API Key | ✅ |
| `ANTHROPIC_API_KEY` | Anthropic Claude API Key | ✅ |

</details>

---

## 📚 API Reference

Here are the primary endpoints for the API Server.

### Authentication & Users

| Method | Endpoint | Description | Auth Required |
| --- | --- | --- | --- |
| `POST` | `/signup` | Register a new user account | ❌ |
| `POST` | `/login` | Authenticate and retrieve JWT | ❌ |
| `POST` | `/init2FA` | Initialize TOTP 2FA setup | ✅ |
| `POST` | `/verify2FA` | Verify 2FA code to finalize login | ✅ |
| `GET` | `/user/{uid}` | Retrieve user profile details | ✅ |
| `PUT` | `/user/{uid}` | Update user information | ✅ |
| `GET` | `/server-status` | Health check and system status | ❌ |

---

## 🔒 Security

We take security seriously. AakaarIO implements:

* **Zero-Trust Architecture:** Strict input validation using Pydantic models.
* **Credential Safety:** Passwords are hashed using standard algorithms (never stored in plain text).
* **Session Control:** Secure cookies and persistent session management.

---

## 🤝 Contributing

We welcome contributions! Please follow these steps:

1. Fork the repository.
2. Create a feature branch: `git checkout -b feature/amazing-feature`
3. Commit your changes: `git commit -m 'Add amazing feature'`
4. Push to the branch: `git push origin feature/amazing-feature`
5. Open a Pull Request.

---

**Built with ❤️ by the AakaarIO Team**

[🌐 Website](https://quiet-pup-summary.ngrok-free.app/) • [📧 Contact](https://www.instagram.com/aakaar.io?utm_source=ig_web_button_share_sheet&igsh=ZDNlZDc0MzIxNw==)
