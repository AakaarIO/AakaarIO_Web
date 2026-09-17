# Aakaario — Backend API Documentation

## Base URL
```
http://localhost:8000/api/v1/app/design
```

---

## Endpoints

### 1. POST /generate-ui
Generates a React JSX component using Gemini AI based on a description and niche.

**Request Body**
```json
{
  "description": "a login form with email and password",
  "niche": "SaaS Dashboard"
}
```

| Field | Type | Required | Description |
|---|---|---|---|
| `description` | string | ✅ | What the user wants to generate (max ~500 chars) |
| `niche` | string | ✅ | Must be one of the 7 valid niches (see below) |

**Valid Niches**
```
SaaS Dashboard
E-commerce Store
Landing Page
CRM Admin Panel
Social Media App
Portfolio Site
Booking Scheduling
```

**Success Response — 200**
```json
{
  "code": "function GeneratedComponent() { ... }"
}
```
The `code` field contains clean JSX with no markdown fences.
Ready to inject directly into the iframe srcdoc.

**Error Responses**

| Status | Meaning | Body |
|---|---|---|
| `400` | Invalid niche sent | `{"error": "Unknown niche '...'", "valid_niches": [...]}` |
| `422` | Gemini returned invalid JSX twice | `{"error": "Could not generate valid JSX after 2 attempts"}` |
| `503` | Gemini API unavailable or rate limited | `{"error": "Gemini unavailable", "detail": "..."}` |

---

### 2. POST /generate-ui/stream
Same as above but streams tokens as they arrive using Server-Sent Events.

**Request Body** — identical to `/generate-ui`

**Response** — `text/event-stream`

Each event is a JSON object on a `data:` line:

```
data: {"token": "function"}
data: {"token": " Generated"}
data: {"token": "Component"}
...
data: {"done": true, "code": "function GeneratedComponent() { ... }"}
```

| Event | Meaning |
|---|---|
| `{"token": "..."}` | Next chunk of raw Gemini output |
| `{"done": true, "code": "..."}` | Stream complete — `code` is clean parsed JSX |
| `{"error": "..."}` | Something went wrong during streaming |

**Frontend usage:**
```javascript
const response = await fetch('/api/v1/app/design/generate-ui/stream', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ description, niche })
})

const reader = response.body.getReader()
// read chunks until done: true event
```

---

### 3. GET /health
Check if the backend is running and configured correctly.

**Response — 200**
```json
{
  "status": "ok",
  "model": "<configured model, see /design/health>",
  "niches": 7,
  "niche_list": ["SaaS Dashboard", "E-commerce Store", "..."]
}
```

---

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `GEMINI_API_KEY` | ✅ | Google Gemini API key — get free from aistudio.google.com |
| `SECRET_KEY` | ✅ | Server session secret |
| `DATABASE_URI` | ✅ | SQLite database path |

---

## Running the Server

```bash
cd API-Server
uv run uvicorn app.cai:app --reload --port 8000
```

Server starts at `http://localhost:8000`