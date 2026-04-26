# 🧠 API Server | IntelAICanvas

The **API Server** is the central orchestrator of the AI Web Design platform. It handles user identity, processes requests for the AI-powered canvas, and manages the communication bridge between the frontend UI and the backend AI generation engine.

## 🚀 Core Features

* **Hybrid Auth Engine:** Supports full user lifecycle (Sign-up/Login) while maintaining a "Guest Mode" for immediate usage.
* **Orchestration:** Manages the data flow from the UI to the AI server and back.
* **Prompt Personalization:** Stores user prompt history and provides smart recommendations.
* **State Management:** Keeps track of the "Canvas" state for logged-in users to allow persistent designing.
* **Security:** Implements JWT-based authentication and rate limiting to protect the AI server from abuse.

---

## 🛠️ Usage & Role in Architecture

The API Server acts as the **Logic Tier** in our three-tier system:

1. **Receives:** User prompts or auth credentials from the **UI Server**.
2. **Processes:** Validates data, checks database for user history, or formats prompts.
3. **Requests:** Sends structured instructions to the **AI Server**.
4. **Responds:** Sends the final design code and metadata back to the UI for rendering on the Canvas.

---

## 📡 API Endpoints

> Base URL (testing): `https://quiet-pup-summary.ngrok-free.app/api/v1/app`

### 🔐 User & Authentication

| Status | Method | Endpoint | Description | Auth Required |
| --- | --- | --- | --- | --- |
| ✅ | `POST` | `/user/auth/signup` | Register a new user account. | No |
| ✅ | `POST` | `/user/auth/login` | Authenticate user and return a JWT. | No |
| ✅ | `GET` | `/user/auth/2fa/<uid>` | Fetch the 2FA QRcode & secret | No |
| ✅ | `POST` | `/user/auth/2fa/<uid>` | Authenticate 2FA code and return JWT | No |
| ⏸️ | `POST` | `/user/auth/pswd/change` | Updates password on database | Yes (2FA) |
| ⏸️ | `GET` | `/user/auth/verification/<uid>` | Send verification code e-mail (2fa lost) | No |
| ⏸️ | `GET` | `/user/profile/<uid>>` | Fetch user profile, settings & other data | Yes (JWT) |

### 🎨 Design & AI Communication

| Status | Method | Endpoint | Description | Auth Required |
| --- | --- | --- | --- | --- |
| ⏳ | `POST` | `/design/generate` | Sends user prompt to AI Server; returns generated code. | Yes (JWT) |
| ⏳ | `GET` | `/design/recommendations` | Returns a list of trending or helpful design prompts. | Yes (JWT) |
| ⏳ | `GET` | `/design/history` | Fetches previously saved designs for the user. | Yes (JWT) |
| ⏳ | `POST` | `/design/save` | Manually save a current canvas state to the user's account. | Yes (JWT) |

### 🧑🏻‍💼 Admin Panel

| Status | Method | Endpoint | Description | Auth Required |
| --- | --- | --- | --- | --- |
| ⏸️ | `POST` | `/admin/auth/login` | Authenticate admin credentials -> 2FA Page. | No |
| ⏸️ | `GET` | `/admin/auth/2fa/<uid>` | Fetch the 2FA QRcode & secret | No |
| ⏸️ | `POST` | `/admin/auth/2fa/<uid>` | Authenticate 2FA code & return JWT | No |
| ⏸️ | `GET` | `/admin/view/logs?filter=<filter>` | Fetch all server/filter-based logs | Yes (JWT) |
| ⏸️ | `GET` | `/admin/view/database?filter=<filter>` | Feltch all/filter-based database data | Yes (JWT) |
| ⏸️ | `GET` | `/admin/view/admins` | Fetch all the present admins | Yes (JWT) |
| ⏸️ | `POST` | `/admin/update/permissions` | Updates admin permissions & settings | Yes (JWT) |

### 🛠️ System Health

| Status | Method | Endpoint | Description |
| --- | --- | --- | --- |
| ✅ | `GET` | `/sys/status` | Checks if API, DB, and AI Server are online. |

---

## ⚙️ Setup & Installation

### Environment Variables

Create a `.env` file in the `api-server` directory:

```env
PORT=5000
MySQL_URI=your_mysql_connection_string
JWT_SECRET=your_super_secret_key
AI_SERVER_URL=http://localhost:8000

```

### Running the Server

1. **Install Dependencies:**
```bash
uv sync

```


2. **Start Development Mode:**
```bash
uv run main.py

```



---

## 📦 Data Models (Schemas)

* **User:** `uid`, `email`, `username`, `password`, `credits`, `verification_code`, `code_expires_at`, `twoFA_secret`, `is_2FA_enabled`
* **Token:** `uid`, `owner`, `access_token`, `created_at`, `expires_at`
* **Prompt:** `owner`, `prompt_text`
* **WebPages:** The files will be stored in `./database/webpages/<user_id>/`
---
