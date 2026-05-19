"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, ArrowRight, Sparkles } from "lucide-react";
import { authApi } from "@/services/apiClient";
import { useAuthStore } from "@/store/authStore";

export default function LoginPage() {
  const router = useRouter();
  const { setAuth } = useAuthStore();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [invalidFields, setInvalidFields] = useState<string[]>([]);

  const handleInputChange = (field: string, value: string) => {
    if (field === "email") setEmail(value);
    if (field === "password") setPassword(value);
    if (invalidFields.includes(field))
      setInvalidFields(invalidFields.filter((f) => f !== field));
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const invalid: string[] = [];
    if (!email) invalid.push("email");
    if (!password) invalid.push("password");
    if (invalid.length) { setInvalidFields(invalid); return; }

    setIsLoading(true);
    try {
      const formData = new FormData();
      formData.append("email", email);
      formData.append("password", password);
      formData.append("remember_me", String(rememberMe));

      const { data } = await authApi.login({ email, password, remember_me: rememberMe });

      if (data.token) {
        setAuth({ uid: data.uid, email }, data.token);
        // Persist token as a cookie so Next.js middleware can read it
        document.cookie = `access_token=${data.token}; path=/; SameSite=Lax`;
      }
      router.push("/projects/new");
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        "Invalid email or password.";
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const inputCls = (field: string) =>
    `w-full bg-[#0d0d0d] border rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none transition-all duration-300 ${
      invalidFields.includes(field)
        ? "border-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]"
        : "border-gray-700 focus:border-blue-500"
    }`;

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      transition={{ duration: 0.3 }}
      className="min-h-screen flex items-center justify-center bg-gray-900 p-6"
    >
      <div className="w-full max-w-md">
        <div className="bg-[#1a1a1a]/50 backdrop-blur-xl rounded-3xl p-6 border border-gray-800/50 shadow-2xl">

          {/* Logo */}
          <Link href="/" className="flex items-center gap-3 mb-8 group">
            <div className="flex items-center justify-center w-12 h-12 bg-blue-500 rounded-2xl shadow-lg group-hover:scale-110 transition-transform">
              <Sparkles className="text-white w-7 h-7" />
            </div>
            <span className="text-2xl font-bold">
              <span className="text-white">aakaar</span>
              <span className="text-3xl text-blue-500">IO</span>
            </span>
          </Link>

          <div className="mb-8">
            <h1 className="mb-2 text-3xl font-bold text-white">Welcome Back</h1>
            <p className="text-gray-400">Enter your credentials to continue creating.</p>
          </div>

          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="p-4 mb-6 rounded-xl border bg-red-500/20 border-red-500"
              >
                <p className="text-sm font-bold text-red-500">{error}</p>
              </motion.div>
            )}
          </AnimatePresence>

          <form onSubmit={handleSignIn} className="space-y-6">
            <div>
              <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">
                Email Address
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => handleInputChange("email", e.target.value)}
                placeholder="creator@aakaar.io"
                className={inputCls("email")}
              />
            </div>

            <div>
              <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => handleInputChange("password", e.target.value)}
                  placeholder="••••••••"
                  className={`${inputCls("password")} pr-12`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute text-gray-500 -translate-y-1/2 right-4 top-1/2 hover:text-gray-300"
                >
                  {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 bg-[#0d0d0d] border-gray-700 rounded text-blue-500"
                />
                <span className="text-sm text-gray-400">Remember me</span>
              </label>
              <Link href="/forgot-password" className="text-sm font-medium text-blue-400 hover:text-blue-300">
                Forgot password?
              </Link>
            </div>

            <button
              type="submit"
              id="login-submit"
              disabled={isLoading}
              className="w-full bg-gradient-to-r from-blue-600 via-blue-500 to-cyan-500 hover:brightness-110 text-white font-semibold py-3.5 rounded-xl transition-all duration-300 flex items-center justify-center gap-2 shadow-lg shadow-blue-500/25 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isLoading ? (
                <div className="w-6 h-6 border-2 rounded-full animate-spin border-white/30 border-t-white" />
              ) : (
                <>Sign In <ArrowRight size={20} /></>
              )}
            </button>

            <p className="mt-6 text-sm text-center text-gray-400">
              New to Aakaar.io?{" "}
              <Link href="/signup" className="font-bold text-blue-400 hover:text-blue-300">
                Create an account
              </Link>
            </p>
          </form>
        </div>
      </div>
    </motion.div>
  );
}
