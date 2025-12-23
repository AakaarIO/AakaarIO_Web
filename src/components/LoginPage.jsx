/**
 * LoginPage.jsx
 * ------------------------------------------------------------------
 * Login page for DevGenius AI.
 * Handles user authentication UI and login form state.
 *
 * Tech Stack:
 * - React
 * - Tailwind CSS
 * - react-router-dom
 * - lucide-react icons
 */

import React, { useState } from 'react';
import { Eye, EyeOff, ArrowRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export default function LoginPage() {
  const navigate = useNavigate();

  /* ------------------------------------------------------------------
     State
  ------------------------------------------------------------------ */

  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);

  /* ------------------------------------------------------------------
     Handlers
  ------------------------------------------------------------------ */

  const handleSignIn = async (e) => {
    e.preventDefault();

    // Validate form inputs
    if (!email || !password) {
      alert('Please fill in all fields');
      return;
    }

    try {
      // Create FormData object instead of JSON body
      const formData = new FormData();
      formData.append('email', email);
      formData.append('password', password);
      formData.append('rememberMe', rememberMe);

      // POST request with FormData format
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        body: formData, // FormData instead of JSON.stringify
        // Note: DO NOT set Content-Type header - browser will set it automatically with boundary
      });

      if (!response.ok) {
        throw new Error(`Login failed: ${response.statusText}`);
      }

      const data = await response.json();
      console.log('Login successful:', data);

      // Store auth token if provided
      if (data.token) {
        localStorage.setItem('authToken', data.token);
      }

      // Redirect to dashboard or home
      navigate('/dashboard');
    } catch (error) {
      console.error('Sign in error:', error);
      alert(`Sign in failed: ${error.message}`);
    }
  };

  /* ------------------------------------------------------------------
     Icons
  ------------------------------------------------------------------ */

  const CodeIcon = ({ className }) => (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <polyline points="16 18 22 12 16 6" />
      <polyline points="8 6 2 12 8 18" />
    </svg>
  );

  /* ------------------------------------------------------------------
     Render
  ------------------------------------------------------------------ */

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#1a0b2e] via-[#2d1b4e] to-[#1a0b2e] flex items-center justify-center p-4">
      <div className="w-full max-w-6xl grid md:grid-cols-2 gap-8 items-center">

        {/* ==============================================================
            LEFT SECTION — Brand Visual / Messaging
        ============================================================== */}
        <div className="flex flex-col items-center justify-center space-y-8">
          <div className="relative w-full max-w-md aspect-square flex items-center justify-center">

            {/* Animated Sphere */}
            <div className="relative w-96 h-96">
              <div className="absolute inset-0 bg-gradient-to-br from-purple-600 via-fuchsia-500 to-cyan-400 rounded-full opacity-20 blur-3xl animate-pulse" />
              <div className="absolute inset-8 bg-gradient-conic from-purple-500 via-fuchsia-500 to-cyan-400 rounded-full opacity-30 blur-2xl" />

              {/* Central Sphere */}
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="relative w-80 h-80">

                  {/* Outer Rings */}
                  {[...Array(8)].map((_, i) => (
                    <div
                      key={i}
                      className="absolute inset-0 border-2 border-purple-400/30 rounded-full"
                      style={{
                        transform: `scale(${1 - i * 0.12}) rotateX(${i * 15}deg) rotateY(${i * 10}deg)`,
                        borderColor: `rgba(${168 + i * 10}, ${85 + i * 20}, ${247 - i * 10}, ${0.3 - i * 0.03})`,
                      }}
                    />
                  ))}

                  {/* Inner Glow */}
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="w-32 h-32 bg-gradient-to-br from-cyan-300 via-purple-300 to-fuchsia-400 rounded-full blur-xl opacity-80" />
                    <div className="absolute w-20 h-20 bg-white rounded-full blur-md opacity-60" />
                  </div>

                  {/* Spiral Particles */}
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

          {/* Brand Copy */}
          <div className="text-center space-y-4">
            <h1 className="text-4xl md:text-5xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 via-purple-500 to-pink-500 drop-shadow-lg">
              Create Without Limits
            </h1>
            <p className="text-gray-400 text-lg max-w-md mx-auto">
              Transform your raw ideas into fluid, living digital realities with our morphing design engine.
            </p>
          </div>
        </div>

        {/* ==============================================================
            RIGHT SECTION — Login Form
        ============================================================== */}
        <div className="w-full max-w-md mx-auto">
          <div className="bg-[#1a1a1a]/50 backdrop-blur-xl rounded-3xl p-8 border border-gray-800/50 shadow-2xl">

            {/* Logo */}
            <div className="flex items-center gap-3 mb-8">
              <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-purple-600 rounded-xl flex items-center justify-center">
                <CodeIcon className="h-5 w-5 text-white" />
              </div>
              <span className="text-white text-xl font-semibold">
                DevGenius AI
              </span>
            </div>

            {/* Header */}
            <div className="mb-8">
              <h2 className="text-3xl font-bold text-white mb-2">
                Welcome Back
              </h2>
              <p className="text-gray-400">
                Enter your credentials to continue creating.
              </p>
            </div>

            {/* ==========================================================
                Login Form
            ========================================================== */}
            <div className="space-y-6">

              {/* Email */}
              <div>
                <label className="block text-gray-400 text-sm font-medium mb-2 uppercase tracking-wide">
                  Email Address
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="creator@devgeniusai.com"
                  className="w-full bg-[#0d0d0d] border border-gray-700 rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none focus:border-purple-500 transition-colors"
                />
              </div>

              {/* Password */}
              <div>
                <label className="block text-gray-400 text-sm font-medium mb-2 uppercase tracking-wide">
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-[#0d0d0d] border border-gray-700 rounded-xl px-4 py-3.5 pr-12 text-gray-300 focus:outline-none focus:border-purple-500 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300 transition-colors"
                  >
                    {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                  </button>
                </div>
              </div>

              {/* Remember Me */}
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 rounded border-gray-600 bg-[#0d0d0d] text-purple-600"
                  />
                  <span className="text-gray-400 text-sm">
                    Remember me
                  </span>
                </label>

                <button className="text-gray-400 text-sm hover:text-purple-400 transition-colors">
                  Forgot Password?
                </button>
              </div>

              {/* Submit */}
              <button
                onClick={handleSignIn}
                className="w-full bg-gradient-to-r from-purple-600 via-fuchsia-500 to-cyan-500 text-white font-semibold py-3.5 rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-purple-500/25"
              >
                Sign In
                <ArrowRight size={20} />
              </button>

              {/* Footer */}
              <p className="text-center text-gray-400 text-sm">
                New to DevGenius AI?{' '}
                <span
                  onClick={() => navigate('/signup')}
                  className="text-purple-400 hover:text-purple-300 cursor-pointer font-medium"
                >
                  Start creating
                </span>
              </p>

            </div>
          </div>
        </div>
      </div>

      {/* Animation Keyframes */}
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
    </div>
  );
}
