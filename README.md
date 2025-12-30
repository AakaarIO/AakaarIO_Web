# 🌐 IntelAICanvas

An advanced, three-tier platform that transforms natural language into interactive web designs. Featuring a collaborative canvas interface, users can generate, refine, and visualize web components in real-time.

---

## 🏗️ System Architecture

The project is built on a distributed architecture to ensure scalability and separation of concerns:

1. **UI Server (Frontend):** A responsive interface featuring a **Google Stage-inspired Canvas**. It handles user interactions, prompt refinement, and real-time design rendering.
2. **API Server (Orchestrator):** The central hub. It manages user authentication, stores prompt history, fetches recommendations, and coordinates communication between the UI and the AI engine.
3. **AI Server (Intelligence):** The dedicated processing unit that translates user intent into clean HTML/CSS/JS code structures.

---

## ✨ Key Features

* **The Canvas:** A workspace designed like Google Stage where designs are rendered dynamically and can be iterated upon.
* **Hybrid Authentication:** * **Guest Mode:** Use the tool immediately without an account.
* **User Accounts:** Log in to save your history, favorite designs, and custom prompts.


* **Prompt Engineering Hub:** Not sure what to build? We provide **AI-powered recommendations** to help you craft the perfect prompt for high-quality designs.
* **Real-time Synchronization:** The API server ensures that your canvas stays updated as the AI generates code.

---

## 🛠️ Technical Stack

| Tier | Responsibility | Tech (Suggested) |
| --- | --- | --- |
| **UI Server** | Canvas & User Interface | React / Next.js, Tailwind CSS |
| **API Server** | Logic, Auth, & Routing | Python (FastAPI/Django) |
| **AI Server** | Large Language Model (LLM) | Gemini API / Ollama / LangChain |
| **Database** | User Data & Prompt Storage | MongoDB / PostgreSQL |

---

## 🚦 Getting Started

### 1. Clone the Workspace

```bash
git clone https://github.com/arman29-dev/IntelAICanvas.git
cd IntelAICanvas

```

### 2. Setup Services

You will need to start three separate services. Ensure you have your `.env` files configured in each directory.

* **API Server:**
```bash
cd API-Server && uv sync && uv run main.py

```


* **AI Server:**
```bash
cd ai-server && pip install -r requirements.txt && python main.py

```


* **UI Server:**
```bash
cd ui-server && npm install && npm run dev

```



---

## 💡 How it Works

1. **Input:** The user enters a prompt or selects a **Recommendation** from the UI.
2. **Request:** The UI sends the request to the **API Server**.
3. **Processing:** The API Server checks for authentication (to save data) and then forwards the request to the **AI Server**.
4. **Generation:** The AI Server generates the code and returns it to the API.
5. **Render:** The API pushes the data to the UI, where the **Canvas** renders the code into a live website preview.

---

<!--## 📸 Screenshots

*(Add your screenshots here)*

> **Top Tip:** Include a GIF of the "Canvas" rendering a website to show off the Google Stage-like experience!

----->

## 🤝 Contributing

Pull requests are welcome. For major changes, please open an issue first to discuss what you would like to change.
