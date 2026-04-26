"use client";

/**
 * New Project page — takes a natural language description,
 * calls the Blueprint Agent API, then SSE-streams the result.
 * Route: /projects/new
 */
import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useRouter } from "next/navigation";
import { Sparkles, ArrowRight, Lightbulb, Wand2, LayoutDashboard } from "lucide-react";
import { projectsApi } from "@/services/apiClient";
import { useGenerationStatus } from "@/hooks/useGenerationStatus";

const SUGGESTIONS = [
  "A modern CRM for a small Indian textile business with lead tracking and WhatsApp notifications",
  "An e-commerce store for handmade jewellery with Razorpay payment and GST invoice",
  "A SaaS dashboard for tracking daily sales, inventory, and profit margins",
  "A booking platform for a yoga studio with session scheduling and online payments",
];

const TEMPLATES = [
  { id: "crm",        name: "CRM",         gradient: "from-blue-500 to-cyan-500",    prompt: "A CRM for an Indian SMB with lead pipeline, contact management, follow-up reminders, and WhatsApp integration" },
  { id: "ecommerce",  name: "E-Commerce",  gradient: "from-blue-400 to-cyan-400",    prompt: "An e-commerce store with product catalogue, Razorpay checkout, GST invoice generation, and order tracking" },
  { id: "saas",       name: "SaaS",        gradient: "from-indigo-500 to-blue-500",  prompt: "A SaaS product with user auth, subscription billing, usage analytics dashboard, and API key management" },
  { id: "booking",    name: "Booking",     gradient: "from-teal-500 to-cyan-500",    prompt: "A service booking platform with calendar scheduling, payment collection, customer management, and email confirmations" },
  { id: "dashboard",  name: "Dashboard",   gradient: "from-blue-600 to-indigo-500",  prompt: "An analytics dashboard with KPI cards, chart widgets, data tables, user roles, and CSV export" },
  { id: "marketplace",name: "Marketplace", gradient: "from-purple-500 to-blue-500",  prompt: "A multi-vendor marketplace with vendor onboarding, product listings, orders, commissions, and Razorpay split payments" },
];

// ─── Status overlay (shows SSE stream) ────────────────────────────
function GenerationOverlay({ taskId }: { taskId: string }) {
  const { state, message } = useGenerationStatus(taskId);
  const router = useRouter();

  const STEPS = ["PENDING", "PROCESSING", "SUBMITTED", "REVIEWING", "APPROVED"];
  const step = STEPS.indexOf(state);

  if (state === "APPROVED") {
    setTimeout(() => router.push(`/projects/${taskId}`), 800);
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#050510]/95 backdrop-blur-xl"
    >
      <motion.div
        animate={{ scale: [1, 1.08, 1] }}
        transition={{ duration: 2.5, repeat: Infinity }}
        className="w-24 h-24 rounded-full bg-gradient-to-br from-blue-600 to-cyan-400 flex items-center justify-center mb-8 shadow-[0_0_60px_rgba(59,130,246,0.5)]"
      >
        <Sparkles className="w-12 h-12 text-white" />
      </motion.div>

      <h2 className="text-3xl font-bold text-white mb-2">Building your Blueprint</h2>
      <p className="text-gray-400 mb-10">{message || "AI agents working…"}</p>

      {/* Progress steps */}
      <div className="flex gap-2 mb-10">
        {STEPS.map((s, i) => (
          <div key={s} className={`h-2 w-12 rounded-full transition-all duration-500 ${i <= step ? "bg-blue-500" : "bg-gray-700"}`} />
        ))}
      </div>

      <p className="text-sm text-gray-500">State: <span className="text-blue-400 font-mono">{state}</span></p>

      {state === "FAILED" && (
        <p className="mt-4 text-red-400">Generation failed. Please try again.</p>
      )}
    </motion.div>
  );
}

// ─── Main page ─────────────────────────────────────────────────────
export default function NewProjectPage() {
  const [prompt, setPrompt] = useState("");
  const [activeTab, setActiveTab] = useState<"prompt" | "templates">("prompt");
  const [selectedTemplate, setSelectedTemplate] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [taskId, setTaskId] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (!prompt.trim()) return;
    setIsLoading(true);
    setError("");
    try {
      const { data } = await projectsApi.generate({ prompt: prompt.trim() });
      setTaskId(data.task_id);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        "Generation failed. Please try again.";
      setError(msg);
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#050510] text-white relative overflow-hidden">

      {/* Background blobs */}
      <div className="pointer-events-none absolute inset-0">
        <motion.div animate={{ x: [0, 80, 0], y: [0, -50, 0] }} transition={{ duration: 12, repeat: Infinity }}
          className="absolute top-1/4 left-1/4 w-[500px] h-[500px] rounded-full bg-blue-600/10 blur-3xl" />
        <motion.div animate={{ x: [0, -60, 0], y: [0, 60, 0] }} transition={{ duration: 15, repeat: Infinity }}
          className="absolute bottom-1/4 right-1/4 w-[400px] h-[400px] rounded-full bg-cyan-500/10 blur-3xl" />
      </div>

      {taskId && <GenerationOverlay taskId={taskId} />}

      <div className="relative z-10 flex flex-col items-center px-6 py-16">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-4xl">

          {/* Heading */}
          <div className="mb-10 text-center">
            <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.2 }}
              className="inline-flex items-center gap-2 px-4 py-2 mb-6 bg-blue-900/30 rounded-full">
              <Wand2 className="w-4 h-4 text-blue-400" />
              <span className="text-sm font-medium text-blue-400">AI-Powered Generation</span>
            </motion.div>
            <h1 className="mb-4 text-4xl font-bold md:text-5xl">
              What would you like to{" "}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-cyan-400">create</span>?
            </h1>
            <p className="text-lg text-gray-400">Describe your idea or choose a template to get started</p>
          </div>

          {/* Tab switcher */}
          <div className="flex justify-center mb-8">
            <div className="inline-flex p-1 border border-gray-800 rounded-xl bg-gray-900/50">
              {[["prompt", "Describe Your Idea"], ["templates", "Choose Template"]].map(([id, label]) => (
                <button key={id} id={`tab-${id}`}
                  onClick={() => setActiveTab(id as "prompt" | "templates")}
                  className={`px-6 py-2.5 rounded-lg text-sm font-medium transition-all ${
                    activeTab === id
                      ? "bg-gradient-to-r from-blue-600 to-cyan-600 text-white shadow-lg"
                      : "text-gray-400 hover:text-white"
                  }`}>
                  {id === "prompt" ? <Wand2 className="inline w-4 h-4 mr-2" /> : <LayoutDashboard className="inline w-4 h-4 mr-2" />}
                  {label}
                </button>
              ))}
            </div>
          </div>

          <AnimatePresence mode="wait">
            {activeTab === "prompt" ? (
              <motion.div key="prompt" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}>
                {/* Prompt box */}
                <div className="relative max-w-2xl mx-auto">
                  <div className="p-2 border border-gray-700 rounded-2xl bg-gray-900/50 backdrop-blur-md">
                    {error && (
                      <div className="px-4 py-2 mb-2 text-sm text-red-400 border rounded-lg bg-red-500/10 border-red-500/20">
                        {error}
                      </div>
                    )}
                    <textarea
                      id="prompt-input"
                      value={prompt}
                      onChange={(e) => { setPrompt(e.target.value); setSelectedTemplate(null); }}
                      onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) handleSubmit(); }}
                      placeholder="e.g., A CRM for a small textile business in Surat with lead tracking and WhatsApp notifications…"
                      className="w-full min-h-[140px] bg-transparent resize-none text-base placeholder:text-gray-600 focus:outline-none text-gray-200 px-2 py-2"
                      disabled={isLoading}
                    />
                    <div className="flex items-center justify-between px-2 pb-2">
                      <span className="text-xs text-gray-600">Ctrl+Enter to generate</span>
                      <button id="generate-btn" onClick={handleSubmit} disabled={!prompt.trim() || isLoading}
                        className="flex items-center gap-2 rounded-full bg-gradient-to-r from-blue-600 to-cyan-600 px-6 py-2.5 text-sm font-semibold text-white transition-all hover:scale-105 hover:shadow-xl disabled:opacity-50 disabled:cursor-not-allowed group">
                        {isLoading ? (
                          <div className="w-5 h-5 border-2 rounded-full animate-spin border-white/30 border-t-white" />
                        ) : (
                          <><Sparkles className="w-4 h-4" />Generate<ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" /></>
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Suggestions */}
                <div className="max-w-2xl mx-auto mt-8">
                  <div className="flex items-center gap-2 mb-4 text-gray-500">
                    <Lightbulb className="w-4 h-4" />
                    <span className="text-sm">Try one of these ideas</span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {SUGGESTIONS.map((s, i) => (
                      <motion.button key={i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 * i }}
                        onClick={() => setPrompt(s)}
                        className="p-4 text-sm text-left text-gray-400 border border-gray-800 rounded-xl bg-gray-900/30 hover:border-blue-500 hover:text-white transition-all">
                        {s}
                      </motion.button>
                    ))}
                  </div>
                </div>
              </motion.div>
            ) : (
              <motion.div key="templates" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 mb-6">
                  {TEMPLATES.map((t, i) => (
                    <motion.button key={t.id} id={`template-${t.id}`}
                      initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 * i }}
                      onClick={() => { setSelectedTemplate(t.id); setPrompt(t.prompt); }}
                      className={`relative group text-left p-5 rounded-2xl border transition-all duration-300 ${
                        selectedTemplate === t.id
                          ? "border-blue-500 bg-blue-900/20 scale-[1.02]"
                          : "border-gray-800 bg-gray-900/30 hover:border-blue-500"
                      }`}>
                      <div className={`w-12 h-12 rounded-xl bg-gradient-to-br ${t.gradient} flex items-center justify-center mb-4 group-hover:scale-110 transition-transform`}>
                        <Sparkles className="w-6 h-6 text-white" />
                      </div>
                      <h3 className="font-semibold text-white">{t.name}</h3>
                    </motion.button>
                  ))}
                </div>

                {selectedTemplate && (
                  <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
                    className="max-w-2xl mx-auto p-6 border border-blue-500/30 rounded-2xl bg-gray-900/50 backdrop-blur-md">
                    <p className="text-sm italic text-gray-400 mb-4">"{prompt}"</p>
                    <div className="flex justify-end">
                      <button id="use-template-btn" onClick={handleSubmit}
                        className="flex items-center gap-2 rounded-full bg-gradient-to-r from-blue-600 to-cyan-500 px-6 py-2.5 text-sm font-semibold text-white hover:scale-105 transition-all group">
                        <Sparkles className="w-4 h-4" />
                        Use This Template
                        <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                      </button>
                    </div>
                  </motion.div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </div>
    </div>
  );
}
