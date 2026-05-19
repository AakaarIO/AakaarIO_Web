'use client';


/**
 * PasswordManagement.jsx
 * ------------------------------------------------------------------
 * Common page for Password Change and Forgot Password.
 *
 * Tech Stack:
 * - React
 * - Tailwind CSS
 * - react-router-dom
 * - lucide-react icons
 * - framer-motion
 */

import React, { useState } from 'react';
import { Eye, EyeOff, ArrowRight, ShieldCheck, Sparkles } from 'lucide-react';
import { useRouter, usePathname } from 'next/navigation';
import { motion } from 'framer-motion';

export default function PasswordManagement() {
  const darkMode = true;
  const router = useRouter();
  const pathname = usePathname();
  const isForgotPassword = pathname === '/forgot-password';

  /* ------------------------------------------------------------------
     State
  ------------------------------------------------------------------ */

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [userId, setUserId] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [invalidFields, setInvalidFields] = useState([]);

  /* ------------------------------------------------------------------
     Handlers
  ------------------------------------------------------------------ */

  const handleInputChange = (field, value) => {
    if (field === 'userId') setUserId(value);
    if (field === 'newPassword') setNewPassword(value);
    if (field === 'confirmPassword') setConfirmPassword(value);
    
    // Remove field from invalidFields when user starts typing
    if (invalidFields.includes(field)) {
      setInvalidFields(invalidFields.filter(f => f !== field));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    
    const newInvalidFields = [];
    if (!userId) newInvalidFields.push('userId');
    if (!newPassword) newInvalidFields.push('newPassword');
    if (!confirmPassword) newInvalidFields.push('confirmPassword');

    if (newInvalidFields.length > 0) {
      setInvalidFields(newInvalidFields);
      setError('Please fill in all fields');
      return;
    }

    if (newPassword !== confirmPassword) {
      setInvalidFields(['newPassword', 'confirmPassword']);
      setError('Passwords do not match');
      return;
    }

    setIsLoading(true);

    try {
      const endpoint = isForgotPassword 
        ? import.meta.env.VITE_API_USER_PSWD_CHANGE 
        : import.meta.env.VITE_API_USER_PSWD_CHANGE;

      const formData = new FormData();
      formData.append('userId', userId);
      formData.append('newPassword', newPassword);

      const response = await fetch(`${import.meta.env.VITE_API_BASE_URL}${endpoint}`, {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || 'Operation failed. Please check your details.');
      }

      setSuccess(`Password ${isForgotPassword ? 'reset' : 'changed'} successfully!`);
      
      // Redirect after success
      setTimeout(() => {
        router.push('/login');
      }, 2000);
    } catch (error) {
      setError(error.message);
    } finally {
      setIsLoading(false);
    }
  };

  /* ----------------------------- Render ----------------------------- */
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
          
        {/* ------------------------------------------------------------------
            LEFT SECTION
        ------------------------------------------------------------------ */}
        
        <div className="flex flex-col items-center justify-center space-y-16">
          <div className="relative flex items-center justify-center w-full max-w-md aspect-square">
            <div className="relative w-[400px] h-[400px] flex items-center justify-center">
              <div className="absolute inset-0 bg-gradient-to-br from-blue-600 via-blue-500 to-cyan-400 rounded-full opacity-10 blur-[80px] animate-pulse" />
              <div className="absolute inset-8 from-blue-500 via-blue-500 to-cyan-400 rounded-full opacity-15 blur-[50px] bg-gradient-conic" />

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
                      <div className="absolute inset-0 bg-blue-500 rounded-2xl opacity-40 blur-2xl animate-pulse" />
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
                        <div className="z-50 pointer-events-auto">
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
                            className="flex items-center justify-center w-12 h-12 overflow-hidden transition-all border shadow-2xl rounded-2xl backdrop-blur-md bg-gray-900/90 border-white/20 group/logo"
                          >
                            <img
                              src={logo.url}
                              alt={logo.name}
                              className="object-contain transition-transform w-7 h-7 group-hover/logo:scale-110"
                              onError={(e) => {
                                e.target.style.display = 'none';
                                e.target.parentElement.innerHTML = `<span class="text-xs font-bold text-blue-400">${logo.name.substring(0, 2)}</span>`;
                              }}
                            />
                          </motion.div>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-4 text-center">
            <h1 className="text-4xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-blue-400 via-blue-500 to-cyan-500 drop-shadow-lg md:text-5xl">
              Create Without Limits
            </h1>
            <p className="max-w-md mx-auto text-lg leading-relaxed text-gray-400">
              Build the future. Join our community of creators.
            </p>
          </div>
        </div>

          {/* ==============================================================
              RIGHT SECTION — Form
          ============================================================== */}
          <div className="w-full max-w-md mx-auto">
            <div className="bg-[#1a1a1a]/50 backdrop-blur-xl rounded-3xl p-6 border border-gray-800/50 shadow-2xl">

              {/* Logo */}
              <div className="flex items-center gap-3 mb-8 cursor-pointer group" onClick={() => router.push('/')}>
                <div className="flex items-center justify-center w-12 h-12 transition-transform bg-blue-500 shadow-lg rounded-2xl group-hover:scale-110">
                  <Sparkles className="text-white w-7 h-7" />
                </div>
                <span className="text-2xl font-bold">
                  <span className="text-white">Aakaar</span>
                  <span className="text-blue-500">
                    .io
                  </span>
                </span>
              </div>

              {/* Header */}
              <div className="mb-8">
                <h2 className="mb-2 text-3xl font-bold text-white">
                  {isForgotPassword ? 'Reset Password' : 'Change Password'}
                </h2>
                <p className="text-gray-400">
                  {isForgotPassword 
                    ? 'Verify your identity to regain access.' 
                    : 'Update your password below.'}
                </p>
              </div>

              {/* Feedback Messages */}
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

              {success && (
                <div className="p-4 mb-6 rounded-xl border duration-300 bg-green-500/20 border-green-500 animate-in fade-in slide-in-from-top-2 shadow-[0_0_15px_rgba(34,197,94,0.2)]">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center justify-center w-6 h-6 bg-green-500 rounded-full shadow-lg shadow-green-500/50">
                      <ShieldCheck className="w-4 h-4 text-white" />
                    </div>
                    <p className="text-sm font-bold tracking-wide text-green-500 uppercase">{success}</p>
                  </div>
                </div>
              )}

              {/* Form */}
              <form onSubmit={handleSubmit} className="space-y-5">
                
                {/* User ID / Email */}
                <div>
                  <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">
                    User ID / Email
                  </label>
                  <input
                    type="text"
                    value={userId}
                    onChange={(e) => handleInputChange('userId', e.target.value)}
                    placeholder="creator@aakaar.io"
                    className={`w-full bg-[#0d0d0d] border rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none transition-all duration-300 ${
                      invalidFields.includes('userId') 
                        ? 'border-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]' 
                        : 'border-gray-700 focus:border-blue-500'
                    }`}
                  />
                </div>

                {/* New Password */}
                <div>
                  <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">
                    New Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => handleInputChange('newPassword', e.target.value)}
                      placeholder="••••••••"
                      className={`w-full bg-[#0d0d0d] border rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none transition-all duration-300 pr-12 ${
                        invalidFields.includes('newPassword') 
                          ? 'border-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]' 
                          : 'border-gray-700 focus:border-blue-500'
                      }`}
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

                {/* Confirm Password */}
                <div>
                  <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">
                    Confirm Password
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => handleInputChange('confirmPassword', e.target.value)}
                      placeholder="••••••••"
                      className={`w-full bg-[#0d0d0d] border rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none transition-all duration-300 pr-12 ${
                        invalidFields.includes('confirmPassword') 
                          ? 'border-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]' 
                          : 'border-gray-700 focus:border-blue-500'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="absolute text-gray-500 transition-colors -translate-y-1/2 right-4 top-1/2 hover:text-gray-300"
                    >
                      {showConfirmPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                    </button>
                  </div>
                </div>

                {/* Submit */}
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full bg-gradient-to-r from-blue-600 via-blue-500 to-cyan-500 hover:brightness-110 text-white font-semibold py-3.5 rounded-xl transition-all duration-300 flex items-center justify-center gap-2 shadow-lg shadow-blue-500/25 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isLoading ? (
                    <div className="w-6 h-6 border-2 rounded-full animate-spin border-white/30 border-t-white" />
                  ) : (
                    <>
                      {isForgotPassword ? 'Reset Password' : 'Update Password'}
                      <ArrowRight size={20} />
                    </>
                  )}
                </button>

                {/* Footer */}
                <p className="text-sm text-center text-gray-400">
                  Remembered your password?{' '}
                  <span
                    onClick={() => router.push('/login')}
                    className="font-medium text-blue-400 transition-colors cursor-pointer hover:text-blue-300"
                  >
                    Back to Sign In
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


/**
 * PasswordManagement.jsx
 * ------------------------------------------------------------------
 * Common page for Password Change and Forgot Password.
 *
 * Tech Stack:
 * - React
 * - Tailwind CSS
 * - react-router-dom
 * - lucide-react icons
 * - framer-motion
 */

import React, { useState } from 'react';
import { Eye, EyeOff, ArrowRight, ShieldCheck, Sparkles } from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';

export default function PasswordManagement() {
  const darkMode = true;
  const navigate = useNavigate();
  const location = useLocation();
  const isForgotPassword = location.pathname === '/forgot-password';

  /* ------------------------------------------------------------------
     State
  ------------------------------------------------------------------ */

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [userId, setUserId] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [invalidFields, setInvalidFields] = useState([]);

  /* ------------------------------------------------------------------
     Handlers
  ------------------------------------------------------------------ */

  const handleInputChange = (field, value) => {
    if (field === 'userId') setUserId(value);
    if (field === 'newPassword') setNewPassword(value);
    if (field === 'confirmPassword') setConfirmPassword(value);
    
    // Remove field from invalidFields when user starts typing
    if (invalidFields.includes(field)) {
      setInvalidFields(invalidFields.filter(f => f !== field));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    
    const newInvalidFields = [];
    if (!userId) newInvalidFields.push('userId');
    if (!newPassword) newInvalidFields.push('newPassword');
    if (!confirmPassword) newInvalidFields.push('confirmPassword');

    if (newInvalidFields.length > 0) {
      setInvalidFields(newInvalidFields);
      setError('Please fill in all fields');
      return;
    }

    if (newPassword !== confirmPassword) {
      setInvalidFields(['newPassword', 'confirmPassword']);
      setError('Passwords do not match');
      return;
    }

    setIsLoading(true);

    try {
      const endpoint = isForgotPassword 
        ? import.meta.env.VITE_API_USER_PSWD_CHANGE 
        : import.meta.env.VITE_API_USER_PSWD_CHANGE;

      const formData = new FormData();
      formData.append('userId', userId);
      formData.append('newPassword', newPassword);

      const response = await fetch(`${import.meta.env.VITE_API_BASE_URL}${endpoint}`, {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || 'Operation failed. Please check your details.');
      }

      setSuccess(`Password ${isForgotPassword ? 'reset' : 'changed'} successfully!`);
      
      // Redirect after success
      setTimeout(() => {
        navigate('/login');
      }, 2000);
    } catch (error) {
      setError(error.message);
    } finally {
      setIsLoading(false);
    }
  };

  /* ----------------------------- Render ----------------------------- */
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
          
        {/* ------------------------------------------------------------------
            LEFT SECTION
        ------------------------------------------------------------------ */}
        
        <div className="flex flex-col items-center justify-center space-y-16">
          <div className="relative flex items-center justify-center w-full max-w-md aspect-square">
            <div className="relative w-[400px] h-[400px] flex items-center justify-center">
              <div className="absolute inset-0 bg-gradient-to-br from-blue-600 via-blue-500 to-cyan-400 rounded-full opacity-10 blur-[80px] animate-pulse" />
              <div className="absolute inset-8 from-blue-500 via-blue-500 to-cyan-400 rounded-full opacity-15 blur-[50px] bg-gradient-conic" />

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
                      <div className="absolute inset-0 bg-blue-500 rounded-2xl opacity-40 blur-2xl animate-pulse" />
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
                        <div className="z-50 pointer-events-auto">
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
                            className="flex items-center justify-center w-12 h-12 overflow-hidden transition-all border shadow-2xl rounded-2xl backdrop-blur-md bg-gray-900/90 border-white/20 group/logo"
                          >
                            <img
                              src={logo.url}
                              alt={logo.name}
                              className="object-contain transition-transform w-7 h-7 group-hover/logo:scale-110"
                              onError={(e) => {
                                e.target.style.display = 'none';
                                e.target.parentElement.innerHTML = `<span class="text-xs font-bold text-blue-400">${logo.name.substring(0, 2)}</span>`;
                              }}
                            />
                          </motion.div>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-4 text-center">
            <h1 className="text-4xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-blue-400 via-blue-500 to-cyan-500 drop-shadow-lg md:text-5xl">
              Create Without Limits
            </h1>
            <p className="max-w-md mx-auto text-lg leading-relaxed text-gray-400">
              Build the future. Join our community of creators.
            </p>
          </div>
        </div>

          {/* ==============================================================
              RIGHT SECTION — Form
          ============================================================== */}
          <div className="w-full max-w-md mx-auto">
            <div className="bg-[#1a1a1a]/50 backdrop-blur-xl rounded-3xl p-6 border border-gray-800/50 shadow-2xl">

              {/* Logo */}
              <div className="flex items-center gap-3 mb-8 cursor-pointer group" onClick={() => navigate('/')}>
                <div className="flex items-center justify-center w-12 h-12 transition-transform bg-blue-500 shadow-lg rounded-2xl group-hover:scale-110">
                  <Sparkles className="text-white w-7 h-7" />
                </div>
                <span className="text-2xl font-bold">
                  <span className="text-white">Aakaar</span>
                  <span className="text-blue-500">
                    .io
                  </span>
                </span>
              </div>

              {/* Header */}
              <div className="mb-8">
                <h2 className="mb-2 text-3xl font-bold text-white">
                  {isForgotPassword ? 'Reset Password' : 'Change Password'}
                </h2>
                <p className="text-gray-400">
                  {isForgotPassword 
                    ? 'Verify your identity to regain access.' 
                    : 'Update your password below.'}
                </p>
              </div>

              {/* Feedback Messages */}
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

              {success && (
                <div className="p-4 mb-6 rounded-xl border duration-300 bg-green-500/20 border-green-500 animate-in fade-in slide-in-from-top-2 shadow-[0_0_15px_rgba(34,197,94,0.2)]">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center justify-center w-6 h-6 bg-green-500 rounded-full shadow-lg shadow-green-500/50">
                      <ShieldCheck className="w-4 h-4 text-white" />
                    </div>
                    <p className="text-sm font-bold tracking-wide text-green-500 uppercase">{success}</p>
                  </div>
                </div>
              )}

              {/* Form */}
              <form onSubmit={handleSubmit} className="space-y-5">
                
                {/* User ID / Email */}
                <div>
                  <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">
                    User ID / Email
                  </label>
                  <input
                    type="text"
                    value={userId}
                    onChange={(e) => handleInputChange('userId', e.target.value)}
                    placeholder="creator@aakaar.io"
                    className={`w-full bg-[#0d0d0d] border rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none transition-all duration-300 ${
                      invalidFields.includes('userId') 
                        ? 'border-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]' 
                        : 'border-gray-700 focus:border-blue-500'
                    }`}
                  />
                </div>

                {/* New Password */}
                <div>
                  <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">
                    New Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => handleInputChange('newPassword', e.target.value)}
                      placeholder="••••••••"
                      className={`w-full bg-[#0d0d0d] border rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none transition-all duration-300 pr-12 ${
                        invalidFields.includes('newPassword') 
                          ? 'border-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]' 
                          : 'border-gray-700 focus:border-blue-500'
                      }`}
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

                {/* Confirm Password */}
                <div>
                  <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">
                    Confirm Password
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => handleInputChange('confirmPassword', e.target.value)}
                      placeholder="••••••••"
                      className={`w-full bg-[#0d0d0d] border rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none transition-all duration-300 pr-12 ${
                        invalidFields.includes('confirmPassword') 
                          ? 'border-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]' 
                          : 'border-gray-700 focus:border-blue-500'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="absolute text-gray-500 transition-colors -translate-y-1/2 right-4 top-1/2 hover:text-gray-300"
                    >
                      {showConfirmPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                    </button>
                  </div>
                </div>

                {/* Submit */}
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full bg-gradient-to-r from-blue-600 via-blue-500 to-cyan-500 hover:brightness-110 text-white font-semibold py-3.5 rounded-xl transition-all duration-300 flex items-center justify-center gap-2 shadow-lg shadow-blue-500/25 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isLoading ? (
                    <div className="w-6 h-6 border-2 rounded-full animate-spin border-white/30 border-t-white" />
                  ) : (
                    <>
                      {isForgotPassword ? 'Reset Password' : 'Update Password'}
                      <ArrowRight size={20} />
                    </>
                  )}
                </button>

                {/* Footer */}
                <p className="text-sm text-center text-gray-400">
                  Remembered your password?{' '}
                  <span
                    onClick={() => navigate('/login')}
                    className="font-medium text-blue-400 transition-colors cursor-pointer hover:text-blue-300"
                  >
                    Back to Sign In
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
