"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, ArrowRight, Sparkles } from "lucide-react";
import { authApi } from "@/services/apiClient";
import { useAuthStore } from "@/store/authStore";

const strengthScore = (pass: string) => {
  let s = 0;
  if (pass.length >= 8) s++;
  if (/[A-Z]/.test(pass)) s++;
  if (/[a-z]/.test(pass)) s++;
  if (/[0-9]/.test(pass)) s++;
  if (/[^A-Za-z0-9]/.test(pass)) s++;
  return s;
};
const strengthColor = (s: number) =>
  s <= 2 ? "bg-red-500" : s <= 3 ? "bg-yellow-500" : s <= 4 ? "bg-blue-400" : "bg-green-500";
const strengthLabel = (s: number) =>
  s === 0 ? "" : s <= 2 ? "Weak" : s <= 3 ? "Medium" : s <= 4 ? "Strong" : "Very Strong";

export default function SignupPage() {
  const router = useRouter();
  const { setAuth } = useAuthStore();

  const [form, setForm] = useState({ fullName: "", email: "", password: "", confirmPassword: "" });
  const [showPw, setShowPw] = useState(false);
  const [showCpw, setShowCpw] = useState(false);
  const [agreeToTerms, setAgreeToTerms] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [invalidFields, setInvalidFields] = useState<string[]>([]);

  const strength = strengthScore(form.password);

  const handleChange = (field: string, value: string) => {
    setForm({ ...form, [field]: value });
    if (invalidFields.includes(field))
      setInvalidFields(invalidFields.filter((f) => f !== field));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const invalid: string[] = [];
    const emailR = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const pwR = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;

    if (!form.fullName) invalid.push("fullName");
    if (!form.email || !emailR.test(form.email)) invalid.push("email");
    if (!form.password || !pwR.test(form.password)) invalid.push("password");
    if (!form.confirmPassword || form.password !== form.confirmPassword)
      invalid.push("confirmPassword");
    if (!agreeToTerms) invalid.push("agreeToTerms");

    if (invalid.length) { setInvalidFields(invalid); return; }

    setIsLoading(true);
    try {
      const { data } = await authApi.signup({
        fullname: form.fullName,
        email: form.email,
        password: form.password,
      });
      if (data.token) {
        setAuth({ uid: data.uid, email: form.email, fullname: form.fullName }, data.token);
        document.cookie = `access_token=${data.token}; path=/; SameSite=Lax`;
      }
      router.push("/projects/new");
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        "Registration failed. Please try again.";
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const cls = (f: string) =>
    `w-full bg-[#0d0d0d] border rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none transition-all duration-300 ${
      invalidFields.includes(f)
        ? "border-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]"
        : "border-gray-700 focus:border-blue-500"
    }`;

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      className="min-h-screen flex items-center justify-center bg-gray-900 p-6"
    >
      <div className="w-full max-w-md">
        <div className="bg-[#1a1a1a]/50 backdrop-blur-xl rounded-3xl p-5 border border-gray-800/50 shadow-2xl">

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
            <h1 className="mb-2 text-3xl font-bold text-white">Start Creating</h1>
            <p className="text-gray-400">Join thousands of creators building the future.</p>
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

          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Full Name */}
            <div>
              <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">Full Name</label>
              <input id="fullName" type="text" value={form.fullName}
                onChange={(e) => handleChange("fullName", e.target.value)}
                placeholder="John Doe" className={cls("fullName")} />
            </div>

            {/* Email */}
            <div>
              <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">Email Address</label>
              <input id="email" type="email" value={form.email}
                onChange={(e) => handleChange("email", e.target.value)}
                placeholder="creator@aakaar.io" className={cls("email")} />
            </div>

            {/* Password */}
            <div>
              <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">Password</label>
              <div className="relative">
                <input id="password" type={showPw ? "text" : "password"} value={form.password}
                  onChange={(e) => handleChange("password", e.target.value)}
                  placeholder="••••••••" className={`${cls("password")} pr-12`} />
                <button type="button" onClick={() => setShowPw(!showPw)}
                  className="absolute text-gray-500 -translate-y-1/2 right-4 top-1/2 hover:text-gray-300">
                  {showPw ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
              {form.password && (
                <div className="mt-2 space-y-1">
                  <div className="flex justify-between text-[10px] font-semibold uppercase tracking-wider px-1">
                    <span className="text-gray-500">Security</span>
                    <span className={strength <= 2 ? "text-red-400" : strength <= 3 ? "text-yellow-400" : "text-green-400"}>
                      {strengthLabel(strength)}
                    </span>
                  </div>
                  <div className="flex gap-1 h-1">
                    {[...Array(5)].map((_, i) => (
                      <div key={i} className={`h-full flex-1 rounded-full transition-all duration-300 ${i < strength ? strengthColor(strength) : "bg-gray-700/30"}`} />
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Confirm Password */}
            <div>
              <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">Confirm Password</label>
              <div className="relative">
                <input id="confirmPassword" type={showCpw ? "text" : "password"} value={form.confirmPassword}
                  onChange={(e) => handleChange("confirmPassword", e.target.value)}
                  placeholder="••••••••" className={`${cls("confirmPassword")} pr-12`} />
                <button type="button" onClick={() => setShowCpw(!showCpw)}
                  className="absolute text-gray-500 -translate-y-1/2 right-4 top-1/2 hover:text-gray-300">
                  {showCpw ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
            </div>

            {/* Terms */}
            <div className="flex items-start gap-2">
              <input type="checkbox" id="terms" checked={agreeToTerms}
                onChange={(e) => { setAgreeToTerms(e.target.checked); if (invalidFields.includes("agreeToTerms")) setInvalidFields(invalidFields.filter(f => f !== "agreeToTerms")); }}
                className={`w-4 h-4 rounded bg-[#0d0d0d] text-blue-600 mt-0.5 ${invalidFields.includes("agreeToTerms") ? "ring-2 ring-red-500/20 border-red-500" : "border-gray-600"}`} />
              <label htmlFor="terms" className="text-sm text-gray-400">
                I agree to the{" "}
                <button type="button" className="text-blue-400 hover:text-blue-300">Terms of Service</button>
                {" "}and{" "}
                <button type="button" className="text-blue-400 hover:text-blue-300">Privacy Policy</button>
              </label>
            </div>

            <button type="submit" id="signup-submit" disabled={!agreeToTerms || isLoading}
              className="w-full bg-gradient-to-r from-blue-600 via-blue-500 to-cyan-500 hover:brightness-110 text-white font-semibold py-3.5 rounded-xl transition-all duration-300 flex items-center justify-center gap-2 shadow-lg shadow-blue-500/25 disabled:opacity-50 disabled:cursor-not-allowed">
              {isLoading ? (
                <div className="w-6 h-6 border-2 rounded-full animate-spin border-white/30 border-t-white" />
              ) : (
                <>Create Account <ArrowRight size={20} /></>
              )}
            </button>

            <p className="text-sm text-center text-gray-400">
              Already have an account?{" "}
              <Link href="/login" className="font-medium text-blue-400 hover:text-blue-300">Sign in</Link>
            </p>
          </form>
        </div>
      </div>
    </motion.div>
  );
}
