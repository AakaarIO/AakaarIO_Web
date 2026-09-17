'use client';

/**
 * SignUp.jsx
 * ----------------------------------------
 * Sign-up page for Aakaar.io.
 * Handles new user registration UI and form state.
 * 
 * Tech Stack:
 * - React
 * - Tailwind CSS
 * - next/navigation (App Router)
 * - lucide-react icons
 */

import React, { useState } from 'react';
import { Eye, EyeOff, ArrowRight, Sparkles } from 'lucide-react';
import { motion } from 'framer-motion';

import { useRouter } from 'next/navigation';
export default function SignUpPage() {
  const darkMode = true;
  const router = useRouter();

  /* ----------------------------- State ----------------------------- */
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreeToTerms, setAgreeToTerms] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [invalidFields, setInvalidFields] = useState([]);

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
  const handleInputChange = (field, value) => {
    setFormData({ ...formData, [field]: value });
    // Remove field from invalidFields when user starts typing/correcting
    if (invalidFields.includes(field)) {
      setInvalidFields(invalidFields.filter(f => f !== field));
    }
  };

  const handleCreateAccount = async (e) => {
    e.preventDefault();
    setError('');
    const newInvalidFields = [];

    // RegEx Patterns
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;

    // Validate form inputs
    if (!formData.fullName) newInvalidFields.push('fullName');
    if (!formData.email || !emailRegex.test(formData.email)) newInvalidFields.push('email');
    if (!formData.password || !passwordRegex.test(formData.password)) newInvalidFields.push('password');
    if (!formData.confirmPassword || formData.password !== formData.confirmPassword) newInvalidFields.push('confirmPassword');
    if (!agreeToTerms) newInvalidFields.push('agreeToTerms');

    if (newInvalidFields.length > 0) {
      setInvalidFields(newInvalidFields);
      return;
    }

    setIsLoading(true);

    try {
      // Create FormData object instead of JSON body
      const form = new FormData();
      form.append('fullname', formData.fullName);
      form.append('email', formData.email);
      
      if (formData.password && formData.confirmPassword && formData.password === formData.confirmPassword) {
        form.append('password', formData.password);
      }

      // POST request with FormData format
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_BASE_URL}${process.env.NEXT_PUBLIC_API_USER_SIGNUP}`, {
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
      router.push('/editor');
    } catch (error) {
      setError(error.message || 'An unexpected error occurred. Please try again.');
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

        {/* ------------------------------------------------------------------
            RIGHT SECTION
        ------------------------------------------------------------------ */}
        <div className="w-full max-w-md mx-auto">
          <div className="bg-[#1a1a1a]/50 backdrop-blur-xl rounded-3xl p-5 border border-gray-800/50 shadow-2xl">

            {/* Logo */}
            <div className="flex items-center gap-3 mb-8 cursor-pointer group" onClick={() => router.push('/')}>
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
                Start Creating
              </h2>
              <p className="text-gray-400">
                Join thousands of creators building the future.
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
                    handleInputChange('fullName', e.target.value)
                  }
                  placeholder="John Doe"
                  className={`w-full bg-[#0d0d0d] border rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none transition-all duration-300 ${
                    invalidFields.includes('fullName') 
                      ? 'border-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]' 
                      : 'border-gray-700 focus:border-blue-500'
                  }`}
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
                    handleInputChange('email', e.target.value)
                  }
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
                    type={showPassword ? "text" : "password"}
                    value={formData.password}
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

                {/* Password Strength Meter */}
                {formData.password && (
                  <div className="mt-2 space-y-1.5">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">
                        Security Strength
                      </span>
                      <span className={`text-[10px] font-bold uppercase tracking-wider ${strengthScore <= 2 ? 'text-red-400' : strengthScore <= 3 ? 'text-yellow-400' : 'text-green-400'}`}>
                        {getStrengthLabel(strengthScore)}
                      </span>
                    </div>
                    <div className="flex w-full h-1 gap-1 overflow-hidden bg-gray-800 rounded-full">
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
                    onChange={(e) => handleInputChange('confirmPassword', e.target.value)}
                    className={`w-full bg-[#0d0d0d] border rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none transition-all duration-300 pr-12 ${
                      invalidFields.includes('confirmPassword') 
                        ? 'border-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]' 
                        : 'border-gray-700 focus:border-blue-500'
                    }`}
                    placeholder="••••••••"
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

              {/* Terms & Conditions */}
              <div className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={agreeToTerms}
                  onChange={(e) => {
                    setAgreeToTerms(e.target.checked);
                    if (invalidFields.includes('agreeToTerms')) {
                      setInvalidFields(invalidFields.filter(f => f !== 'agreeToTerms'));
                    }
                  }}
                  className={`w-4 h-4 rounded bg-[#0d0d0d] text-blue-600 focus:ring-0 focus:ring-offset-0 mt-0.5 transition-all duration-300 ${
                    invalidFields.includes('agreeToTerms') 
                      ? 'border-red-500 ring-2 ring-red-500/20' 
                      : 'border-gray-600'
                  }`}
                />
                <label className="text-sm text-gray-400">
                  I agree to the{' '}
                  <button type="button" className="text-blue-400 transition-colors hover:text-blue-300">
                    Terms of Service
                  </button>{' '}
                  and{' '}
                  <button type="button" className="text-blue-400 transition-colors hover:text-blue-300">
                    Privacy Policy
                  </button>
                </label>
              </div>

              {/* Create Account Button */}
              <button
                type="submit"
                disabled={!agreeToTerms || isLoading}
                className="w-full bg-gradient-to-r from-blue-600 via-blue-500 to-cyan-500 hover:brightness-110 text-white font-semibold py-3.5 rounded-xl transition-all duration-300 flex items-center justify-center gap-2 shadow-lg shadow-blue-500/25 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isLoading ? (
                  <div className="w-6 h-6 border-2 rounded-full animate-spin border-white/30 border-t-white" />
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
                  onClick={() => router.push('/login')}
                  className="font-medium text-blue-400 cursor-pointer hover:text-blue-300"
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
