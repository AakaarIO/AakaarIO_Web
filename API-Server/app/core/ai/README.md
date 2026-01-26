# 🤖 AI Server | IntelAICanvas

The **AI Server** is the high-performance processing unit of the platform. It takes raw natural language from the **API Server**, interprets the user’s design intent, and outputs structured code ready for the **Canvas** to render.

---

## 🛠️ Core Responsibilities

* **Semantic Analysis:** Deconstructs user prompts to identify layout, color palettes, and component requirements.
* **Code Generation:** Produces clean, semantic, and responsive HTML/CSS (or React/Tailwind) code blocks.
* **Prompt Brainstorming:** Generates high-quality "Design Recommendations" to inspire users who are unsure how to start.
* **Contextual Refinement:** Understands follow-up prompts (e.g., "now make the buttons blue") by maintaining a temporary session context.

---

## 🔄 The Data Flow

The AI Server doesn't talk directly to the user; it acts as a specialized worker for the API Server.

1. **Request Inbound:** The **UI** captures a prompt  **API Server** forwards it to the **AI Server**.
2. **AI Logic:** The model processes the prompt and generates a design "snapshot" (JSON/HTML).
3. **Recommendation Engine:** Simultaneously, the AI suggests 3 related prompts for further design refinement.
4. **Response Outbound:** The AI Server sends the code and recommendations back to the **API Server**, which then pushes them to the **UI**.

---

## 📡 Service Interface (Internal Endpoints)

> **Note:** These endpoints are typically called by the **API Server**, not the client directly.

### 🖋️ Generation

| Method | Endpoint | Data In | Data Out |
| --- | --- | --- | --- |
| `POST` | `/ai/generate-design` | `{ "prompt": "..." }` | `{ "code": "...", "style": "..." }` |
| `POST` | `/ai/refine` | `{ "history": [], "new_prompt": "..." }` | Updated code snapshot. |

### 💡 Intelligence

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/ai/recommend-prompts` | Generates 5 unique design prompts based on current trends. |
| `POST` | `/ai/analyze-structure` | Breaks down a design into its atomic components (Header, Hero, etc.). |

---

## ⚙️ Setup & Tech Stack

* **Engine:** Python (FastAPI / Flask) or Node.js.
* **LLM Integration:** Gemini 1.5 Flash (optimized for speed/code) or OpenAI GPT-4o.
* **Environment Variables:**
```env
LLM_API_KEY=your_key
MAX_TOKENS=2048
TEMPERATURE=0.7

```



## 🧪 Testing the AI Logic

To test the generation without the UI, use a cURL command:

```bash
curl -X POST http://localhost:8000/ai/generate-design \
     -H "Content-Type: application/json" \
     -d '{"prompt": "A modern landing page for a space travel agency"}'

```

---

## 📦 Output Format

The AI Server is configured to return a structured JSON object to the API server:

```json
{
  "html": "<div class='hero'>...</div>",
  "css": ".hero { background: black; }",
  "recommendations": [
    "Add a starry background",
    "Change font to futuristic Sans Serif",
    "Add a booking form"
  ]
}

```