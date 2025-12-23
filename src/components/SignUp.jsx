/**
 * SignUp.jsx
 * ----------------------------------------
 * Sign-up page for DevGenius AI.
 * Handles new user registration UI and form state.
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

export default function SignUp() {
  const navigate = useNavigate();

  /* ----------------------------- State ----------------------------- */
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreeToTerms, setAgreeToTerms] = useState(false);

  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    password: '',
    confirmPassword: '',
  });

  /* ----------------------------- Handlers ----------------------------- */
  const handleCreateAccount = async (e) => {
    e.preventDefault();

    // Validate form inputs
    if (!formData.fullName || !formData.email || !formData.password || !formData.confirmPassword) {
      alert('Please fill in all fields');
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      alert('Passwords do not match');
      return;
    }

    if (!agreeToTerms) {
      alert('Please agree to the Terms of Service and Privacy Policy');
      return;
    }

    try {
      // Create FormData object instead of JSON body
      const form = new FormData();
      form.append('fullName', formData.fullName);
      form.append('email', formData.email);
      form.append('password', formData.password);
      form.append('confirmPassword', formData.confirmPassword);

      // POST request with FormData format
      const response = await fetch('/api/auth/signup', {
        method: 'POST',
        body: form, // FormData instead of JSON.stringify
        // Note: DO NOT set Content-Type header - browser will set it automatically with boundary
      });

      if (!response.ok) {
        throw new Error(`Signup failed: ${response.statusText}`);
      }

      const data = await response.json();
      console.log('Signup successful:', data);

      // Store auth token if provided
      if (data.token) {
        localStorage.setItem('authToken', data.token);
      }

      // Redirect to dashboard or onboarding
      navigate('/dashboard');
    } catch (error) {
      console.error('Signup error:', error);
      alert(`Signup failed: ${error.message}`);
    }
  };

  /* ----------------------------- Icons ----------------------------- */
  const CodeIcon = ({ className }) => (
    <svg
      xmlns="http://www.w3.org/2000/svg"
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

  /* ----------------------------- Render ----------------------------- */
  return (
    <div className="min-h-screen bg-gradient-to-br from-[#1a0b2e] via-[#2d1b4e] to-[#1a0b2e] flex items-center justify-center p-6">
      <div className="w-full max-w-6xl grid md:grid-cols-2 gap-12 items-center">

        {/* ------------------------------------------------------------------
            LEFT SECTION
        ------------------------------------------------------------------ */}
        <div className="flex flex-col items-center justify-center space-y-8">
          <div className="relative w-full max-w-md aspect-square flex items-center justify-center">
            <div className="relative w-96 h-96">
              <div className="absolute inset-0 bg-gradient-to-br from-purple-600 via-fuchsia-500 to-cyan-400 rounded-full opacity-20 blur-3xl animate-pulse"></div>
              <div className="absolute inset-8 bg-gradient-conic from-purple-500 via-fuchsia-500 to-cyan-400 rounded-full opacity-30 blur-2xl"></div>

              <div className="absolute inset-0 flex items-center justify-center">
                <div className="relative w-80 h-80">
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

                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="w-32 h-32 bg-gradient-to-br from-cyan-300 via-purple-300 to-fuchsia-400 rounded-full blur-xl opacity-80"></div>
                    <div className="absolute w-20 h-20 bg-white rounded-full blur-md opacity-60"></div>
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

          <div className="text-center space-y-4">
            <h1 className="text-4xl md:text-5xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 via-purple-500 to-pink-500 drop-shadow-lg">
               Imagine It. Prompt It. Publish It.
            </h1>
            <p className="text-gray-400 text-lg max-w-md mx-auto">
              Describe your idea in plain language and watch AI design, structure, and launch your website instantly.
            </p>
          </div>
        </div>

        {/* ------------------------------------------------------------------
            RIGHT SECTION
        ------------------------------------------------------------------ */}
        <div className="w-full max-w-md mx-auto">
          <div className="bg-[#1a1a1a]/50 backdrop-blur-xl rounded-3xl p-8 border border-gray-800/50 shadow-2xl">

            {/* Logo */}
            <div className="flex items-center gap-3 mb-8">
              <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-purple-600 rounded-xl flex items-center justify-center">
                <CodeIcon className="h-5 w-5 text-white" />
              </div>
              <span className="text-white text-xl font-semibold">DevGenius AI</span>
            </div>

            {/* Header */}
            <div className="mb-8">
              <h2 className="text-3xl font-bold text-white mb-2">
                Start Creating
              </h2>
              <p className="text-gray-400">
                Join thousands of creators building the future.
              </p>
            </div>

            {/* Form */}
            <form onSubmit={handleCreateAccount} className="space-y-5">

              {/* Full Name */}
              <div>
                <label className="block text-gray-400 text-sm font-medium mb-2 uppercase tracking-wide">
                  Full Name
                </label>
                <input
                  type="text"
                  value={formData.fullName}
                  onChange={(e) =>
                    setFormData({ ...formData, fullName: e.target.value })
                  }
                  placeholder="John Doe"
                  className="w-full bg-[#0d0d0d] border border-gray-700 rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none focus:border-purple-500 transition-colors"
                />
              </div>

              {/* Email */}
              <div>
                <label className="block text-gray-400 text-sm font-medium mb-2 uppercase tracking-wide">
                  Email Address
                </label>
                <input
                  type="email"
                  value={formData.email}
                  onChange={(e) =>
                    setFormData({ ...formData, email: e.target.value })
                  }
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
                    type={showPassword ? "text" : "password"}
                    value={formData.password}
                    onChange={(e) => setFormData({...formData, password: e.target.value})}
                    className="w-full bg-[#0d0d0d] border border-gray-700 rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none focus:border-purple-500 transition-colors pr-12"
                    placeholder="••••••••"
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

              {/* Confirm Password */}
              <div>
                <label className="block text-gray-400 text-sm font-medium mb-2 uppercase tracking-wide">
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
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300 transition-colors"
                  >
                    {showConfirmPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                  </button>
                </div>
              </div>

              {/* Terms & Conditions */}
              <div className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={agreeToTerms}
                  onChange={(e) => setAgreeToTerms(e.target.checked)}
                  className="w-4 h-4 rounded border-gray-600 bg-[#0d0d0d] text-purple-600 focus:ring-0 focus:ring-offset-0 mt-0.5"
                />
                <label className="text-gray-400 text-sm">
                  I agree to the{' '}
                  <button type="button" className="text-purple-400 hover:text-purple-300 transition-colors">
                    Terms of Service
                  </button>{' '}
                  and{' '}
                  <button type="button" className="text-purple-400 hover:text-purple-300 transition-colors">
                    Privacy Policy
                  </button>
                </label>
              </div>

              {/* Create Account Button */}
              <button
                type="submit"
                disabled={!agreeToTerms}
                className="w-full bg-gradient-to-r from-purple-600 via-fuchsia-500 to-cyan-500 hover:brightness-110 text-white font-semibold py-3.5 rounded-xl transition-all duration-300 flex items-center justify-center gap-2 shadow-lg shadow-purple-500/25 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Create Account
                <ArrowRight size={20} />
              </button>

              {/* Footer */}
              <p className="text-center text-gray-400 text-sm">
                Already have an account?{' '}
                <span
                  onClick={() => navigate('/login')}
                  className="text-purple-400 hover:text-purple-300 cursor-pointer font-medium"
                >
                  Sign in
                </span>
              </p>
            </form>
          </div>
        </div>
      </div>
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
    </div>
  );
}
