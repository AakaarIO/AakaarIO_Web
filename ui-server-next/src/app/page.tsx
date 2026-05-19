"use client";

import { motion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Sparkles, ArrowRight, Zap, Layers, Globe, Database } from "lucide-react";

const FEATURES = [
  { icon: Zap, label: "Lightning Fast", desc: "NL → working app in 120 seconds" },
  { icon: Layers, label: "Full Stack", desc: "Frontend + Backend + DB + Deploy" },
  { icon: Database, label: "India-Ready", desc: "Razorpay, GST, WhatsApp built-in" },
  { icon: Globe, label: "Production", desc: "Deployed to a live URL instantly" },
];

const STATS = [
  { value: "120s", label: "Avg generation time" },
  { value: "8-QG", label: "Quality gates enforced" },
  { value: "100%", label: "Production-ready output" },
];

export default function HomePage() {
  const router = useRouter();

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="min-h-screen bg-[#050510] text-white overflow-hidden"
    >
      {/* Ambient background */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute top-1/4 left-1/4 w-[600px] h-[600px] rounded-full bg-blue-600/10 blur-3xl animate-pulse" />
        <div className="absolute bottom-1/3 right-1/3 w-[500px] h-[500px] rounded-full bg-cyan-500/8 blur-3xl" />
      </div>

      {/* Nav */}
      <nav className="relative z-10 flex items-center justify-between px-8 py-6 border-b border-gray-800/50">
        <Link href="/" className="flex items-center gap-3">
          <div className="w-10 h-10 bg-blue-500 rounded-xl flex items-center justify-center">
            <Sparkles className="w-6 h-6 text-white" />
          </div>
          <span className="text-xl font-bold">
            <span className="text-white">aakaar</span>
            <span className="text-blue-500">IO</span>
          </span>
        </Link>
        <div className="flex items-center gap-4">
          <Link href="/login" className="text-sm text-gray-400 hover:text-white transition-colors">Sign in</Link>
          <Link href="/signup"
            className="px-5 py-2 text-sm font-semibold bg-gradient-to-r from-blue-600 to-cyan-500 rounded-full hover:brightness-110 transition-all">
            Get Started
          </Link>
        </div>
      </nav>

      {/* Hero */}
      <main className="relative z-10 flex flex-col items-center px-8 pt-24 pb-16 text-center">
        <motion.div
          initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.2 }}
          className="inline-flex items-center gap-2 px-4 py-2 mb-8 bg-blue-900/30 border border-blue-500/20 rounded-full"
        >
          <Zap className="w-4 h-4 text-blue-400" />
          <span className="text-sm text-blue-400 font-medium">AI-Powered Full-Stack Generator</span>
        </motion.div>

        <motion.h1
          initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.3 }}
          className="text-5xl md:text-7xl font-bold leading-tight mb-6 max-w-4xl"
        >
          Build Complete Apps{" "}
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-cyan-400">in Minutes</span>
        </motion.h1>

        <motion.p
          initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.4 }}
          className="text-xl text-gray-400 mb-10 max-w-2xl"
        >
          Describe your project in plain English. Our AI agents generate a production-ready
          full-stack application — frontend, backend, database, and deployment — in 120 seconds.
        </motion.p>

        <motion.div
          initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.5 }}
          className="flex flex-col sm:flex-row gap-4 mb-20"
        >
          <button id="cta-generate"
            onClick={() => router.push("/projects/new")}
            className="group flex items-center gap-2 px-8 py-4 text-white font-semibold bg-gradient-to-r from-blue-600 to-cyan-500 rounded-full hover:scale-105 hover:shadow-xl hover:shadow-blue-500/25 transition-all duration-300">
            Generate Your App
            <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
          </button>
          <Link href="/login"
            className="px-8 py-4 text-white font-semibold border border-gray-700 rounded-full hover:border-blue-500 hover:bg-blue-500/10 transition-all">
            Sign In
          </Link>
        </motion.div>

        {/* Stats */}
        <motion.div
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.6 }}
          className="flex flex-wrap gap-16 justify-center mb-24"
        >
          {STATS.map((s, i) => (
            <div key={i} className="text-center">
              <p className="text-4xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-cyan-400">{s.value}</p>
              <p className="text-sm text-gray-500 mt-1">{s.label}</p>
            </div>
          ))}
        </motion.div>

        {/* Features */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-6 w-full max-w-4xl">
          {FEATURES.map((f, i) => (
            <motion.div key={i}
              initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.7 + i * 0.1 }}
              className="p-6 border border-gray-800 rounded-2xl bg-gray-900/30 hover:border-blue-500/50 hover:bg-blue-500/5 transition-all group"
            >
              <div className="w-10 h-10 bg-blue-500/10 rounded-xl flex items-center justify-center mb-4 group-hover:bg-blue-500/20 transition-colors">
                <f.icon className="w-5 h-5 text-blue-400" />
              </div>
              <h3 className="font-semibold text-white mb-1">{f.label}</h3>
              <p className="text-sm text-gray-500">{f.desc}</p>
            </motion.div>
          ))}
        </div>
      </main>
    </motion.div>
  );
}
