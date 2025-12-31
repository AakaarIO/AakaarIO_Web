# AI Canvas - UI-Server

This is the frontend user interface for the AI Canvas application, a powerful tool designed to build applications based on user requirements using AI and modern web technologies.

## 🚀 Tech Stack

| Category | Technology | Description |
| :--- | :--- | :--- |
| **Framework** | [React 19](https://react.dev/) | Modern UI library with Concurrent Mode and Server Components. |
| **Build Tool** | [Vite 7](https://vitejs.dev/) | Ultra-fast frontend build tool with HMR support. |
| **Styling** | [Tailwind CSS 4](https://tailwindcss.com/) | Utility-first CSS framework for rapid UI development. |
| **Icons** | [Lucide React](https://lucide.dev/) | Beautifully simple, pixel-perfect icons. |
| **Animations** | [Framer Motion](https://www.framer.com/motion/) | Production-ready motion library for React. |
| **Routing** | [React Router 7](https://reactrouter.com/) | Declarative routing for React applications. |
| **Components** | Radix UI / CVA | Accessible UI primitives and class variance authority. |

## ✨ Features

| Feature | Description |
| :--- | :--- |
| **Landing Page** | Responsive and modern entry point for users. |
| **Authentication** | Secure Login and Sign-up flows with form validation. |
| **Prompt Entry** | Dynamic interface for AI interaction and requirement gathering. |
| **Editor Workspace** | Full-featured canvas for building and editing AI applications. |
| **Dark Mode** | Seamlessly toggle between light and dark themes. |
| **Path Aliases** | Simplified imports using the `@/` prefix (mapped to `src/`). |

## 🛠️ Getting Started

### Prerequisites

- Node.js (Latest LTS recommended)
- npm or yarn

### Installation

1. Navigate to the `UI-Server` directory:
   ```bash
   cd AICanvas/UI-Server
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

### Running the Development Server

Start the development server with Hot Module Replacement (HMR):
```bash
npm run dev
```

The application will be available at `http://localhost:5173`.

## 📦 Available Scripts

| Script | Command | Purpose |
| :--- | :--- | :--- |
| `dev` | `npm run dev` | Starts the Vite development server on `localhost:5173`. |
| `build` | `npm run build` | Compiles and optimizes the project for production. |
| `lint` | `npm run lint` | Runs ESLint to identify and fix code quality issues. |
| `preview` | `npm run preview` | Serves the production build locally for testing. |

## 📂 Project Structure

| Directory | Description |
| :--- | :--- |
| `src/assets` | Static files like fonts, icons, and background images. |
| `src/components` | Reusable React components (Common layout & UI primitives). |
| `src/pages` | Top-level view components for each route. |
| `src/styles` | Global CSS files and Tailwind configuration. |
| `src/utils` | Shared utility functions and helper methods. |
| `src/hooks` | Custom React hooks for shared logic. |
| `src/services` | API service layers and external integrations. |
| `src/App.jsx` | Root application component and route definitions. |
| `src/main.jsx` | Entry point that renders the React tree. |

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
