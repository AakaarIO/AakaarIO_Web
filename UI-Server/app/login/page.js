'use client';

/**
 * LoginPage.jsx
 * ------------------------------------------------------------------
 * Login page for Aakaar.io.
 * Handles user authentication UI and login form state.
 *
 * Tech Stack:
 * - React
 * - Tailwind CSS
 * - next/navigation (App Router)
 * - lucide-react icons
 */

import React, { useState } from 'react';
import { Eye, EyeOff, ArrowRight } from 'lucide-react';
import { motion } from 'framer-motion';
import BrandBadge from '@/components/common/BrandBadge';
import TargetCursor from '@/components/common/TargetCursor';
import { LogoMark } from '@/components/landing/sections/Footer';

import { useRouter } from 'next/navigation';
export default function LoginPage() {
  const darkMode = true;
  const router = useRouter();

  /* ------------------------------------------------------------------
     State
  ------------------------------------------------------------------ */

  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [invalidFields, setInvalidFields] = useState([]);

  /* ------------------------------------------------------------------
     Handlers
  ------------------------------------------------------------------ */

  const handleInputChange = (field, value) => {
    if (field === 'email') setEmail(value);
    if (field === 'password') setPassword(value);
    
    // Remove field from invalidFields when user starts typing
    if (invalidFields.includes(field)) {
      setInvalidFields(invalidFields.filter(f => f !== field));
    }
  };

  const handleSignIn = async (e) => {
    e.preventDefault();
    setError('');
    const newInvalidFields = [];

    if (!email) newInvalidFields.push('email');
    if (!password) newInvalidFields.push('password');

    if (newInvalidFields.length > 0) {
      setInvalidFields(newInvalidFields);
      return;
    }

    setIsLoading(true);

    try {
      // Create FormData object instead of JSON body
      const formData = new FormData();
      formData.append('email', email);
      formData.append('password', password);
      formData.append('remember_me', rememberMe);

      // POST request with FormData format
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_BASE_URL}${process.env.NEXT_PUBLIC_API_USER_LOGIN}`, {
        method: 'POST',
        body: formData, // FormData instead of JSON.stringify
        // Note: DO NOT set Content-Type header - browser will set it automatically with boundary
      });

      if (!response.ok) {
        if (response.status === 401) {
          throw new Error('Invalid email or password');
        }
        throw new Error(`Login failed: ${response.statusText}`);
      }

      const data = await response.json();

      // Store auth token if provided
      if (data.token) {
        localStorage.setItem('authToken', data.token);
      }

      // Check for admin role/credentials and redirect accordingly
      if (data.role === 'admin' || data.isAdmin) {
        router.push('/admin/dashboard');
      } else {
        // Redirect to regular user dashboard or home
        router.push('/prompt-entry');
      }
    } catch (error) {
      // Show warning/error if credentials don't match or other error occurs
      setError(error.message || 'Invalid credentials. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  /* ------------------------------------------------------------------
     Render
  ------------------------------------------------------------------ */

  const frameworkLogos = [
    { name: 'React', url: 'https://cdn.simpleicons.org/react/61DAFB', link: 'https://react.dev', group: 0 },
    { name: 'Tailwind', url: 'https://cdn.simpleicons.org/tailwindcss/06B6D4', link: 'https://tailwindcss.com', group: 1 },
    { name: 'TypeScript', url: 'https://cdn.simpleicons.org/typescript/3178C6', link: 'https://www.typescriptlang.org', group: 2 },
    { name: 'MongoDB', url: 'https://cdn.simpleicons.org/mongodb/47A248', link: 'https://www.mongodb.com', group: 0 },
    { name: 'Node.js', url: 'https://cdn.simpleicons.org/nodedotjs/339933', link: 'https://nodejs.org', group: 1 },
    { name: 'OpenAI', url: 'https://cdn.simpleicons.org/openai/FFFFFF', link: 'https://openai.com', group: 2 },
    { name: 'Next.js', url: 'https://cdn.simpleicons.org/nextdotjs/FFFFFF', link: 'https://nextjs.org', group: 0 },
    { name: 'Vite', url: 'https://cdn.simpleicons.org/vite/646CFF', link: 'https://vitejs.dev', group: 1 },
    { name: 'Framer', url: 'https://cdn.simpleicons.org/framer/0055FF', link: 'https://www.framer.com/motion/', group: 2 },
    { name: 'GitHub', url: 'https://cdn.simpleicons.org/github/FFFFFF', link: 'https://github.com', group: 0 },
    { name: 'Vercel', url: 'https://cdn.simpleicons.org/vercel/FFFFFF', link: 'https://vercel.com', group: 1 },
    { name: 'Docker', url: 'https://cdn.simpleicons.org/docker/2496ED', link: 'https://www.docker.com', group: 2 },
    { name: 'Python', url: 'https://cdn.simpleicons.org/python/3776AB', link: 'https://www.python.org', group: 0 },
    { name: 'PostgreSQL', url: 'https://cdn.simpleicons.org/postgresql/4169E1', link: 'https://www.postgresql.org', group: 1 },
    { name: 'Redux', url: 'https://cdn.simpleicons.org/redux/764ABC', link: 'https://redux.js.org', group: 2 },
    { name: 'JavaScript', url: 'https://cdn.simpleicons.org/javascript/F7DF1E', link: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript', group: 0 },
    { name: 'Firebase', url: 'https://cdn.simpleicons.org/firebase/FFCA28', link: 'https://firebase.google.com', group: 1 },
    { name: 'AWS', url: 'https://cdn.simpleicons.org/amazonaws/FFFFFF', link: 'https://aws.amazon.com', group: 2 },
  ];

  const groupSettings = [
    { radius: 120, duration: 25, direction: 1 },  // Inner
    { radius: 170, duration: 35, direction: -1 }, // Middle
    { radius: 220, duration: 45, direction: 1 },  // Outer
  ];

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      transition={{ duration: 0.3 }}
      className={`h-screen flex flex-col overflow-hidden ${darkMode ? 'bg-neutral-900 dark' : 'bg-neutral-50'}`}
    >
      <TargetCursor />
      <main className="flex items-center justify-center flex-grow p-6">
        <div className="grid items-center w-full max-w-6xl gap-12 md:grid-cols-2">

        {/* ==============================================================
            LEFT SECTION — Brand Visual / Messaging
        ============================================================== */}
        <div className="flex flex-col items-center justify-center space-y-16">
          <div className="relative flex items-center justify-center w-full max-w-md aspect-square">

            {/* Animated Sphere */}
            <div className="relative w-[400px] h-[400px] flex items-center justify-center">
              <div className="absolute inset-0 bg-gradient-to-br from-[var(--c-main)] via-[var(--c-main)] to-[var(--c-light)] rounded-full opacity-10 blur-[80px] animate-pulse" />
              <div className="absolute inset-8 from-[var(--c-main)] via-[var(--c-main)] to-[var(--c-light)] rounded-full opacity-15 blur-[50px] bg-gradient-conic" />

              {/* Central Sphere */}
              <div className="relative flex items-center justify-center w-full h-full">
                <div className="relative w-[320px] h-[320px]">

                  {/* Outer Rings */}
                  {[...Array(24)].map((_, i) => (
                    <motion.div
                      key={i}
                      className="absolute inset-0 rounded-full border-[1.5px]"
                      style={{
                        borderColor: `rgba(var(--c-main-rgb), ${(0.4 - i * 0.01).toFixed(3)})`,
                        scale: 1.5 - i * 0.04,
                      }}
                      animate={{
                        rotateZ: i % 2 === 0 ? 360 : -360,
                        opacity: [0.3, 0.5, 0.3],
                      }}
                      transition={{
                        rotateZ: {
                          duration: 40 + (i * 2),
                          repeat: Infinity,
                          ease: "linear"
                        },
                        opacity: {
                          duration: 4 + (i * 0.2),
                          repeat: Infinity,
                          ease: "easeInOut"
                        }
                      }}
                    />
                  ))}

                  <div className="absolute inset-0 z-0 flex items-center justify-center">
                    <div className="absolute w-48 h-48 rounded-full bg-gradient-to-br opacity-60 blur-3xl from-[var(--c-main)]/40 via-[var(--c-main)]/40 to-[var(--c-light)]/40" />
                    <div className="absolute w-24 h-24 rounded-full bg-gradient-to-br from-[var(--c-light)] via-[var(--c-light)] to-[var(--c-main)] opacity-80 blur-xl" />
                    
                  {/* Central Logo */}
                                      <motion.div
                                        initial={{ scale: 0.8, opacity: 0 }}
                                        animate={{ 
                                          scale: [1, 1.05, 1],
                                          opacity: 1 
                                        }}
                                        transition={{ 
                                          scale: {
                                            duration: 4,
                                            repeat: Infinity,
                                            ease: "easeInOut"
                                          },
                                          opacity: { duration: 0.8 }
                                        }}
                      className="relative z-10 flex items-center justify-center"
                                      >
                      <div className="absolute inset-0 rounded-2xl blur-2xl opacity-40 animate-pulse" style={{ background: "var(--c-main)" }} />
                                        <div className="relative flex justify-center items-center w-16 h-16 bg-gradient-to-br from-[var(--c-main)] to-[var(--c-dark)] rounded-2xl border" style={{ boxShadow: "0 0 40px rgba(var(--c-main-rgb), 0.6)", borderColor: "rgba(var(--c-main-rgb), 0.3)" }}>
                                          <span style={{ fontSize: 40, display: 'inline-flex', filter: 'drop-shadow(0 0 15px rgba(255,255,255,0.8))' }}>
                                            <LogoMark />
                                          </span>
                                        </div>
                                      </motion.div>
                  </div>

                  {/* Orbiting Logos */}
                  {frameworkLogos.map((logo) => {
                    const settings = groupSettings[logo.group];
                    const groupLogos = frameworkLogos.filter(l => l.group === logo.group);
                    const indexInGroup = groupLogos.findIndex(l => l.name === logo.name);
                    // Stagger the starting position based on group to prevent vertical alignment
                    const orbitStagger = logo.group * 45; 
                    const angleOffset = (360 / groupLogos.length) * indexInGroup + orbitStagger;
                    
                    return (
                      <motion.div
                        key={`${logo.name}-${logo.group}`}
                        className="absolute inset-0 flex items-center justify-center pointer-events-none"
                        initial={{ rotate: angleOffset }}
                        animate={{
                          rotate: angleOffset + (360 * settings.direction),
                        }}
                        transition={{
                          duration: settings.duration,
                          repeat: Infinity,
                          ease: "linear"
                        }}
                      >
                        <a
                          href={logo.link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="z-50 pointer-events-auto"
                        >
                          <motion.div
                            style={{
                              translateX: settings.radius,
                            }}
                            animate={{
                              rotate: -(angleOffset + (360 * settings.direction)), // Counter-rotate to stay upright
                            }}
                            transition={{
                              duration: settings.duration,
                              repeat: Infinity,
                              ease: "linear"
                            }}
                            className="flex items-center justify-center w-12 h-12 overflow-hidden transition-all border shadow-2xl cursor-pointer rounded-2xl backdrop-blur-md bg-neutral-900/90 border-white/20 hover:border-[var(--c-main)]/50 hover:bg-[var(--c-main)]/20 group/logo"
                          >
                            <img
                              src={logo.url}
                              alt={logo.name}
                              className="object-contain transition-transform w-7 h-7 group-hover/logo:scale-125"
                              onError={(e) => {
                                e.target.style.display = 'none';
                                e.target.parentElement.innerHTML = `<span class="text-xs font-bold" style="color: var(--c-main)">${logo.name.substring(0, 2)}</span>`;
                              }}
                            />
                          </motion.div>
                        </a>
                      </motion.div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Brand Copy */}
          <div className="space-y-4 text-center">
            <h1 className="text-4xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-[var(--c-main)] via-[var(--c-main)] to-[var(--c-light)] drop-shadow-lg md:text-5xl">
              Create Without Limits
            </h1>
            <p className="max-w-md mx-auto text-lg leading-relaxed text-neutral-400">
              Turn your imagination into reality with AI-powered design.
            </p>
          </div>
        </div>

        {/* ==============================================================
            CENTERED LOGIN FORM
        ============================================================== */}
        <div className="w-full max-w-md">
          <div className="bg-[#1a1a1a]/50 backdrop-blur-xl rounded-3xl p-6 border border-neutral-800/50 shadow-2xl">

            {/* Logo — the "A" mark in a themed circle, first letter of
                "akaar.io" (see components/common/BrandBadge.jsx) */}
            <div className="mb-8">
              <BrandBadge size={40} circle={false} />
            </div>

            {/* Header */}
            <div className="mb-8">
              <h2 className="mb-2 text-3xl font-bold text-white">
                Welcome Back
              </h2>
              <p className="text-neutral-400">
                Enter your credentials to continue creating.
              </p>
            </div>

            {/* Error Message Section (Only for API Errors) */}
            {error && !invalidFields.length && (
              <div className="p-4 mb-6 rounded-xl border duration-300 bg-red-500/20 border-red-500 animate-in fade-in slide-in-from-top-2 shadow-[0_0_15px_rgba(239,68,68,0.2)]">
                <div className="flex items-center gap-3">
                  <div className="flex items-center justify-center w-6 h-6 bg-red-500 rounded-full shadow-lg shadow-red-500/50">
                    <span className="text-xs font-black text-white">!</span>
                  </div>
                  <p className="text-sm font-bold tracking-wide text-red-500 uppercase">{error}</p>
                </div>
              </div>
            )}

            {/* ==========================================================
                Login Form
            ========================================================== */}
            <form onSubmit={handleSignIn} className="space-y-6">

              {/* Email */}
              <div>
                <label className="block mb-2 text-sm font-medium tracking-wide text-neutral-400 uppercase">
                  Email Address
                </label>
                <input
                    type="email"
                    value={email}
                    onChange={(e) => handleInputChange('email', e.target.value)}
                    placeholder="creator@aakaar.io"
                    className={`w-full bg-[#0d0d0d] border rounded-xl px-4 py-3.5 text-neutral-300 focus:outline-none transition-all duration-300 ${
                      invalidFields.includes('email') 
                        ? 'border-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]' 
                        : 'border-neutral-700 focus:border-[var(--c-main)]'
                    }`}
                  />
              </div>

              {/* Password */}
              <div>
                <label className="block mb-2 text-sm font-medium tracking-wide text-neutral-400 uppercase">
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => handleInputChange('password', e.target.value)}
                    className={`w-full bg-[#0d0d0d] border rounded-xl px-4 py-3.5 text-neutral-300 focus:outline-none transition-all duration-300 pr-12 ${
                      invalidFields.includes('password') 
                        ? 'border-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]' 
                        : 'border-neutral-700 focus:border-[var(--c-main)]'
                    }`}
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute text-neutral-500 transition-colors -translate-y-1/2 right-4 top-1/2 hover:text-neutral-300"
                  >
                    {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                  </button>
                </div>
              </div>

              {/* Remember Me */}
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 cursor-pointer group">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 bg-[#0d0d0d] border-neutral-700 rounded text-[var(--c-main)] focus:ring-[var(--c-main)] transition-all"
                  />
                  <span className="text-sm text-neutral-400 transition-colors group-hover:text-neutral-300">
                    Remember me
                  </span>
                </label>

                <button 
                  type="button"
                  onClick={() => router.push('/forgot-password')}
                  className="text-sm font-medium transition-colors hover:opacity-80" style={{ color: "var(--c-main)" }}
                >
                  Forgot password?
                </button>
              </div>

              {/* Submit — lifts on hover, the arrow slides forward */}
              <motion.button
                onClick={handleSignIn}
                disabled={isLoading}
                whileHover={!isLoading ? { scale: 1.015, y: -2 } : undefined}
                whileTap={!isLoading ? { scale: 0.98, y: 0 } : undefined}
                transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                className="w-full bg-gradient-to-r from-[var(--c-main)] via-[var(--c-main)] to-[var(--c-dark)] hover:brightness-110 text-white font-semibold py-3.5 rounded-xl flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed group"
                style={{ boxShadow: '0 10px 30px -10px rgba(var(--c-main-rgb), 0.45)' }}
              >
                {isLoading ? (
                  <div className="w-6 h-6 border-2 rounded-full animate-spin border-white/30 border-t-white" />
                ) : (
                  <>
                    Sign In
                    <ArrowRight size={20} className="transition-transform duration-300 group-hover:translate-x-1" />
                  </>
                )}
              </motion.button>

              {/* Footer */}
              <p className="mt-8 text-sm text-center text-neutral-400">
                New to Aakaar.io?{' '}
                <span
                  onClick={() => router.push('/signup')}
                  className="font-bold transition-colors cursor-pointer hover:opacity-80" style={{ color: "var(--c-main)" }}
                >
                  Create an account
                </span>
              </p>
            </form>
          </div>
        </div>
        </div>
      </main>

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
    </motion.div>
  );
}