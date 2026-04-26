
/**
 * LoginPage.jsx
 * ------------------------------------------------------------------
 * Login page for Aakaar.io.
 * Handles user authentication UI and login form state.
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


export default function LoginPage() {
  const darkMode = true;
  const navigate = useNavigate();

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
      const response = await fetch(`${import.meta.env.VITE_API_BASE_URL}${import.meta.env.VITE_API_USER_LOGIN}`, {
        method: 'POST',
        body: formData, // FormData instead of JSON.stringify
        // Note: DO NOT set Content-Type header - browser will set it automatically with boundary
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        if (response.status === 401) {
          throw new Error('Invalid email or password');
        }
        if (response.status === 404) {
          throw new Error('No account found with this email');
        }
        throw new Error(errorData.statusText || errorData.message || `Login failed (${response.status})`);
      }

      const data = await response.json();

      // Store auth token if provided
      if (data.token) {
        localStorage.setItem('authToken', data.token);
      }

      // Check for admin role/credentials and redirect accordingly
      if (data.role === 'admin' || data.isAdmin) {
        navigate('/admin/dashboard');
      } else {
        // Redirect to regular user dashboard or home
        navigate('/');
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
      className={`h-screen flex flex-col overflow-hidden ${darkMode ? 'bg-gray-900 dark' : 'bg-gray-50'}`}
    >
      <main className="flex items-center justify-center flex-grow p-6">
        <div className="grid items-center w-full max-w-6xl gap-12 md:grid-cols-2">

        {/* ==============================================================
            LEFT SECTION — Brand Visual / Messaging
        ============================================================== */}
        <div className="flex flex-col items-center justify-center space-y-16">
          <div className="relative flex items-center justify-center w-full max-w-md aspect-square">

            {/* Animated Sphere */}
            <div className="relative w-[400px] h-[400px] flex items-center justify-center">
              <div className="absolute inset-0 bg-gradient-to-br from-blue-600 via-blue-500 to-cyan-400 rounded-full opacity-10 blur-[80px] animate-pulse" />
              <div className="absolute inset-8 from-blue-500 via-blue-500 to-cyan-400 rounded-full opacity-15 blur-[50px] bg-gradient-conic" />

              {/* Central Sphere */}
              <div className="relative flex items-center justify-center w-full h-full">
                <div className="relative w-[320px] h-[320px]">

                  {/* Outer Rings */}
                  {[...Array(24)].map((_, i) => (
                    <motion.div
                      key={i}
                      className="absolute inset-0 rounded-full border-[1.5px] border-blue-400/30"
                      style={{
                        borderColor: `rgba(${30 + i * 5}, ${160 + i * 2}, ${255}, ${0.4 - i * 0.01})`,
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
                    <div className="absolute w-48 h-48 rounded-full bg-gradient-to-br opacity-60 blur-3xl from-blue-400/40 via-blue-500/40 to-cyan-400/40" />
                    <div className="absolute w-24 h-24 rounded-full bg-gradient-to-br from-blue-300 via-blue-300 to-cyan-400 opacity-80 blur-xl" />
                    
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
                      <div className="absolute inset-0 bg-blue-500 rounded-2xl blur-2xl opacity-40 animate-pulse" />
                                        <div className="relative flex justify-center items-center w-16 h-16 bg-gradient-to-br from-blue-500 to-blue-600 rounded-2xl shadow-[0_0_40px_rgba(59,130,246,0.6)] border border-blue-400/30">
                                          <Sparkles className="w-9 h-9 text-white drop-shadow-[0_0_15px_rgba(255,255,255,0.8)]" />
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
                            className="flex items-center justify-center w-12 h-12 overflow-hidden transition-all border shadow-2xl cursor-pointer rounded-2xl backdrop-blur-md bg-gray-900/90 border-white/20 hover:border-blue-500/50 hover:bg-blue-500/20 group/logo"
                          >
                            <img
                              src={logo.url}
                              alt={logo.name}
                              className="object-contain transition-transform w-7 h-7 group-hover/logo:scale-125"
                              onError={(e) => {
                                e.target.style.display = 'none';
                                e.target.parentElement.innerHTML = `<span class="text-xs font-bold text-blue-400">${logo.name.substring(0, 2)}</span>`;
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
            <h1 className="text-4xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-blue-400 via-blue-500 to-cyan-500 drop-shadow-lg md:text-5xl">
              Create Without Limits
            </h1>
            <p className="max-w-md mx-auto text-lg leading-relaxed text-gray-400">
              Turn your imagination into reality with AI-powered design.
            </p>
          </div>
        </div>

        {/* ==============================================================
            CENTERED LOGIN FORM
        ============================================================== */}
        <div className="w-full max-w-md">
          <div className="bg-[#1a1a1a]/50 backdrop-blur-xl rounded-3xl p-6 border border-gray-800/50 shadow-2xl">

            {/* Logo */}
            <div className="flex items-center gap-3 mb-8 cursor-pointer group" onClick={() => navigate('/')}>
              <div className="flex items-center justify-center w-12 h-12 transition-transform bg-blue-500 shadow-lg rounded-2xl group-hover:scale-110">
                <Sparkles className="text-white w-7 h-7" />
              </div>
              <span className="text-2xl font-bold">
                <span className="text-white">aakaar</span>
                <span className="text-3xl text-blue-500">
                  IO
                </span>
              </span>
            </div>

            {/* Header */}
            <div className="mb-8">
              <h2 className="mb-2 text-3xl font-bold text-white">
                Welcome Back
              </h2>
              <p className="text-gray-400">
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
                <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">
                  Email Address
                </label>
                <input
                    type="email"
                    value={email}
                    onChange={(e) => handleInputChange('email', e.target.value)}
                    placeholder="creator@aakaar.io"
                    className={`w-full bg-[#0d0d0d] border rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none transition-all duration-300 ${
                      invalidFields.includes('email') 
                        ? 'border-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]' 
                        : 'border-gray-700 focus:border-blue-500'
                    }`}
                  />
              </div>

              {/* Password */}
              <div>
                <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => handleInputChange('password', e.target.value)}
                    className={`w-full bg-[#0d0d0d] border rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none transition-all duration-300 pr-12 ${
                      invalidFields.includes('password') 
                        ? 'border-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]' 
                        : 'border-gray-700 focus:border-blue-500'
                    }`}
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute text-gray-500 transition-colors -translate-y-1/2 right-4 top-1/2 hover:text-gray-300"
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
                    className="w-4 h-4 bg-[#0d0d0d] border-gray-700 rounded text-blue-500 focus:ring-blue-500 transition-all"
                  />
                  <span className="text-sm text-gray-400 transition-colors group-hover:text-gray-300">
                    Remember me
                  </span>
                </label>

                <button 
                  type="button"
                  onClick={() => navigate('/forgot-password')}
                  className="text-sm font-medium text-blue-400 transition-colors hover:text-blue-300"
                >
                  Forgot password?
                </button>
              </div>

              {/* Submit */}
              <button
                onClick={handleSignIn}
                disabled={isLoading}
                className="w-full bg-gradient-to-r from-blue-600 via-blue-500 to-cyan-500 hover:brightness-110 text-white font-semibold py-3.5 rounded-xl transition-all duration-300 flex items-center justify-center gap-2 shadow-lg shadow-blue-500/25 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isLoading ? (
                  <div className="w-6 h-6 border-2 rounded-full animate-spin border-white/30 border-t-white" />
                ) : (
                  <>
                    Sign In
                    <ArrowRight size={20} />
                  </>
                )}
              </button>

              {/* Footer */}
              <p className="mt-8 text-sm text-center text-gray-400">
                New to Aakaar.io?{' '}
                <span
                  onClick={() => navigate('/signup')}
                  className="font-bold text-blue-400 transition-colors cursor-pointer hover:text-blue-300"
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
