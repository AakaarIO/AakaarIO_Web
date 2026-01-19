/**
 * SignUp.jsx
 * ----------------------------------------
 * Sign-up page for IntelliCanva.
 * Handles new user registration UI and form state.
 * 
 * Tech Stack:
 * - React
 * - Tailwind CSS
 * - react-router-dom
 * - lucide-react icons
 */

import React, { useState } from 'react';
import { Eye, EyeOff, ArrowRight, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';

export default function SignUpPage() {
  const darkMode = true;
  const navigate = useNavigate();

  /* ----------------------------- State ----------------------------- */
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreeToTerms, setAgreeToTerms] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    password: '',
    confirmPassword: '',
  });

  /* ----------------------------- Helpers ----------------------------- */
  const calculatePasswordStrength = (pass) => {
    let score = 0;
    if (pass.length >= 8) score++;
    if (/[A-Z]/.test(pass)) score++;
    if (/[a-z]/.test(pass)) score++;
    if (/[0-9]/.test(pass)) score++;
    if (/[^A-Za-z0-9]/.test(pass)) score++;
    return score;
  };

  const getStrengthColor = (score) => {
    if (score === 0) return 'bg-gray-700';
    if (score <= 2) return 'bg-red-500';
    if (score <= 3) return 'bg-yellow-500';
    if (score <= 4) return 'bg-blue-400';
    return 'bg-green-500';
  };

  const getStrengthLabel = (score) => {
    if (score === 0) return '';
    if (score <= 2) return 'Weak';
    if (score <= 3) return 'Medium';
    if (score <= 4) return 'Strong';
    return 'Very Strong';
  };

  const strengthScore = calculatePasswordStrength(formData.password);

  /* ----------------------------- Handlers ----------------------------- */
  const handleCreateAccount = async (e) => {
    e.preventDefault();
    setError('');

    // RegEx Patterns
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;

    // Validate form inputs
    if (!formData.fullName || !formData.email || !formData.password || !formData.confirmPassword) {
      setError('Please fill in all fields');
      return;
    }

    if (!emailRegex.test(formData.email)) {
      setError('Please enter a valid email address');
      return;
    }

    if (!passwordRegex.test(formData.password)) {
      setError('Password must be at least 8 characters and include uppercase, lowercase, number, and special character');
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    if (!agreeToTerms) {
      setError('Please agree to the Terms of Service and Privacy Policy');
      return;
    }

    setIsLoading(true);

    try {
      // Create FormData object instead of JSON body
      const form = new FormData();
      form.append('fullName', formData.fullName);
      form.append('email', formData.email);
      form.append('password', formData.password);
      form.append('confirmPassword', formData.confirmPassword);

      // POST request with FormData format
      const response = await fetch(`${import.meta.env.VITE_API_BASE_URL}${import.meta.env.VITE_API_USER_SIGNUP}`, {
        method: 'POST',
        body: form, // FormData instead of JSON.stringify
        // Note: DO NOT set Content-Type header - browser will set it automatically with boundary
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || `Signup failed: ${response.statusText}`);
      }

      const data = await response.json();

      // Store auth token if provided
      if (data.token) {
        localStorage.setItem('authToken', data.token);
      }

      // Redirect to dashboard or onboarding
      navigate('/dashboard');
    } catch (error) {
      setError(error.message || 'An unexpected error occurred. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  /* ----------------------------- Render ----------------------------- */
  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      transition={{ duration: 0.3 }}
      className={`min-h-screen flex flex-col ${darkMode ? 'bg-gray-900 dark' : 'bg-gray-50'}`}
    >
      <main className="flex flex-grow justify-center items-center p-6 py-24">
        <div className="grid gap-12 items-center w-full max-w-6xl md:grid-cols-2">

        {/* ------------------------------------------------------------------
            LEFT SECTION
        ------------------------------------------------------------------ */}
        <div className="flex flex-col justify-center items-center space-y-8">
          <div className="flex relative justify-center items-center w-full max-w-md aspect-square">
            <div className="relative w-96 h-96">
              <div className="absolute inset-0 bg-gradient-to-br from-purple-600 via-fuchsia-500 to-cyan-400 rounded-full opacity-20 blur-3xl animate-pulse"></div>
              <div className="absolute inset-8 from-purple-500 via-fuchsia-500 to-cyan-400 rounded-full opacity-30 blur-2xl bg-gradient-conic"></div>

              <div className="flex absolute inset-0 justify-center items-center">
                <div className="relative w-80 h-80">
                  {[...Array(8)].map((_, i) => (
                    <div
                      key={i}
                      className="absolute inset-0 rounded-full border-2 border-purple-400/30"
                      style={{
                        transform: `scale(${1 - i * 0.12}) rotateX(${i * 15}deg) rotateY(${i * 10}deg)`,
                        borderColor: `rgba(${168 + i * 10}, ${85 + i * 20}, ${247 - i * 10}, ${0.3 - i * 0.03})`,
                      }}
                    />
                  ))}

                  <div className="flex absolute inset-0 justify-center items-center">
                    <div className="w-32 h-32 bg-gradient-to-br from-cyan-300 via-purple-300 to-fuchsia-400 rounded-full opacity-80 blur-xl"></div>
                    <div className="absolute w-20 h-20 bg-white rounded-full opacity-60 blur-md"></div>
                  </div>

                  {[...Array(12)].map((_, i) => (
                    <div
                      key={`particle-${i}`}
                      className="absolute w-2 h-2 bg-purple-400 rounded-full opacity-60"
                      style={{
                        top: '50%',
                        left: '50%',
                        transform: `rotate(${i * 30}deg) translateX(${100 + Math.sin(i) * 20}px)`,
                        animation: `float ${3 + i * 0.2}s ease-in-out infinite`,
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-4 text-center">
            <h1 className="text-4xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 via-purple-500 to-pink-500 drop-shadow-lg md:text-5xl">
               Imagine It. Prompt It. Publish It.
            </h1>
            <p className="mx-auto max-w-md text-lg text-gray-400">
              Describe your idea in plain language and watch AI design, structure, and launch your website instantly.
            </p>
          </div>
        </div>

        {/* ------------------------------------------------------------------
            RIGHT SECTION
        ------------------------------------------------------------------ */}
        <div className="mx-auto w-full max-w-md">
          <div className="bg-[#1a1a1a]/50 backdrop-blur-xl rounded-3xl p-8 border border-gray-800/50 shadow-2xl">

            {/* Logo */}
            <div className="flex gap-3 items-center mb-8 cursor-pointer group" onClick={() => navigate('/')}>
              <div className="flex justify-center items-center w-12 h-12 bg-gradient-to-br from-cyan-400 to-blue-500 rounded-2xl shadow-lg transition-transform group-hover:scale-110">
                <Sparkles className="w-7 h-7 text-white" />
              </div>
              <span className="text-2xl font-bold">
                <span className="text-white">Intelli</span>
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-blue-500">
                  Canva
                </span>
              </span>
            </div>

            {/* Header */}
            <div className="mb-8">
              <h2 className="mb-2 text-3xl font-bold text-white">
                Start Creating
              </h2>
              <p className="text-gray-400">
                Join thousands of creators building the future.
              </p>
            </div>

            {/* Error Message Section */}
            {error && (
              <div className="p-4 mb-6 rounded-xl border duration-300 bg-red-500/10 border-red-500/50 animate-in fade-in slide-in-from-top-2">
                <div className="flex gap-3 items-center">
                  <div className="flex justify-center items-center w-6 h-6 bg-red-500 rounded-full">
                    <span className="text-xs font-bold text-white">!</span>
                  </div>
                  <p className="text-sm font-medium text-red-200">{error}</p>
                </div>
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleCreateAccount} className="space-y-5">

              {/* Full Name */}
              <div>
                <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">
                  Full Name
                </label>
                <input
                  type="text"
                  value={formData.fullName}
                  onChange={(e) =>
                    setFormData({ ...formData, fullName: e.target.value })
                  }
                  placeholder="John Doe"
                  className="w-full bg-[#0d0d0d] border border-gray-700 rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none focus:border-blue-500 transition-colors"
                />
              </div>

              {/* Email */}
              <div>
                <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">
                  Email Address
                </label>
                <input
                  type="email"
                  value={formData.email}
                  onChange={(e) =>
                    setFormData({ ...formData, email: e.target.value })
                  }
                  placeholder="creator@intellicanva.com"
                  className="w-full bg-[#0d0d0d] border border-gray-700 rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none focus:border-blue-500 transition-colors"
                />
              </div>

              {/* Password */}
              <div>
                <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    value={formData.password}
                    onChange={(e) => setFormData({...formData, password: e.target.value})}
                    className="w-full bg-[#0d0d0d] border border-gray-700 rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none focus:border-blue-500 transition-colors pr-12"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-4 top-1/2 text-gray-500 transition-colors -translate-y-1/2 hover:text-gray-300"
                  >
                    {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                  </button>
                </div>

                {/* Password Strength Meter */}
                {formData.password && (
                  <div className="mt-2 space-y-1.5">
                    <div className="flex justify-between items-center px-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">
                        Security Strength
                      </span>
                      <span className={`text-[10px] font-bold uppercase tracking-wider ${strengthScore <= 2 ? 'text-red-400' : strengthScore <= 3 ? 'text-yellow-400' : 'text-green-400'}`}>
                        {getStrengthLabel(strengthScore)}
                      </span>
                    </div>
                    <div className="flex overflow-hidden gap-1 w-full h-1 bg-gray-800 rounded-full">
                      {[...Array(5)].map((_, i) => (
                        <div
                          key={i}
                          className={`h-full flex-1 transition-all duration-500 ${
                            i < strengthScore ? getStrengthColor(strengthScore) : 'bg-gray-700/30'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Confirm Password */}
              <div>
                <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">
                  Confirm Password
                </label>
                <div className="relative">
                  <input
                    type={showConfirmPassword ? "text" : "password"}
                    value={formData.confirmPassword}
                    onChange={(e) => setFormData({...formData, confirmPassword: e.target.value})}
                    className="w-full bg-[#0d0d0d] border border-gray-700 rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none focus:border-purple-500 transition-colors pr-12"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-4 top-1/2 text-gray-500 transition-colors -translate-y-1/2 hover:text-gray-300"
                  >
                    {showConfirmPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                  </button>
                </div>
              </div>

              {/* Terms & Conditions */}
              <div className="flex gap-2 items-start">
                <input
                  type="checkbox"
                  checked={agreeToTerms}
                  onChange={(e) => setAgreeToTerms(e.target.checked)}
                  className="w-4 h-4 rounded border-gray-600 bg-[#0d0d0d] text-purple-600 focus:ring-0 focus:ring-offset-0 mt-0.5"
                />
                <label className="text-sm text-gray-400">
                  I agree to the{' '}
                  <button type="button" className="text-purple-400 transition-colors hover:text-purple-300">
                    Terms of Service
                  </button>{' '}
                  and{' '}
                  <button type="button" className="text-purple-400 transition-colors hover:text-purple-300">
                    Privacy Policy
                  </button>
                </label>
              </div>

              {/* Create Account Button */}
              <button
                type="submit"
                disabled={!agreeToTerms || isLoading}
                className="w-full bg-gradient-to-r from-purple-600 via-fuchsia-500 to-cyan-500 hover:brightness-110 text-white font-semibold py-3.5 rounded-xl transition-all duration-300 flex items-center justify-center gap-2 shadow-lg shadow-purple-500/25 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isLoading ? (
                  <div className="w-6 h-6 rounded-full border-2 animate-spin border-white/30 border-t-white" />
                ) : (
                  <>
                    Create Account
                    <ArrowRight size={20} />
                  </>
                )}
              </button>

              <p className="text-sm text-center text-gray-400">
                Already have an account?{' '}
                <span
                  onClick={() => navigate('/login')}
                  className="font-medium text-purple-400 cursor-pointer hover:text-purple-300"
                >
                  Sign in
                </span>
              </p>
            </form>
          </div>
        </div>
      </div>
      </main>
      {/* REQUIRED FOR PARTICLE ANIMATION */}
      <style>{`
        @keyframes float {
          0%, 100% {
            transform: translateY(0) translateX(0);
          }
          50% {
            transform: translateY(-20px) translateX(10px);
          }
        }
      `}</style>
    </motion.div>
  );
}
