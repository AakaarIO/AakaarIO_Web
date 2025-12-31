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

### 🔐 Authentication

| Method | Endpoint | Description | Auth Required |
| --- | --- | --- | --- |
| `POST` | `/api/auth/signup` | Register a new user account. | No |
| `POST` | `/api/auth/login` | Authenticate user and return a JWT. | No |
| `GET` | `/api/auth/me` | Fetch current user profile. | Yes (JWT) |

### 🎨 Design & AI Communication

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/design/generate` | Sends user prompt to AI Server; returns generated code. |
| `GET` | `/api/design/recommendations` | Returns a list of trending or helpful design prompts. |
| `GET` | `/api/design/history` | Fetches previously saved designs for the user. |
| `POST` | `/api/design/save` | Manually save a current canvas state to the user's account. |

### 🛠️ System Health

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/status` | Checks if API, DB, and AI Server are online. |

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