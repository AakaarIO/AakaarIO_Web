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
import { Eye, EyeOff, ArrowRight, ShieldCheck, Lock, User, KeyRound, Sparkles } from 'lucide-react';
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
  const [userId, setUserId] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [twoFACode, setTwoFACode] = useState('');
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
    if (field === 'twoFACode') setTwoFACode(value.replace(/\D/g, ''));
    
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
    if (!twoFACode) newInvalidFields.push('twoFACode');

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
      formData.append('twoFACode', twoFACode);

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

  /* ------------------------------------------------------------------
     Render
  ------------------------------------------------------------------ */

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      transition={{ duration: 0.3 }}
      className={`min-h-screen flex flex-col ${darkMode ? 'bg-gray-900 dark' : 'bg-gray-50'}`}
    >
      <main className="flex flex-grow justify-center items-center p-4 py-24">
        <div className="grid gap-8 items-center w-full max-w-6xl md:grid-cols-2">

          {/* ==============================================================
              LEFT SECTION — Brand Visual / Messaging
          ============================================================== */}
          <div className="flex flex-col justify-center items-center space-y-8">
            <div className="flex relative justify-center items-center w-full max-w-md aspect-square">

              {/* Animated Sphere */}
              <div className="relative w-96 h-96">
                <div className="absolute inset-0 bg-gradient-to-br from-blue-600 via-blue-500 to-cyan-500 rounded-full opacity-20 blur-3xl animate-pulse" />
                <div className="absolute inset-8 from-blue-500 via-blue-400 to-cyan-500 rounded-full opacity-30 blur-2xl bg-gradient-conic" />

                {/* Central Sphere */}
                <div className="flex absolute inset-0 justify-center items-center">
                  <div className="relative w-80 h-80">

                    {/* Outer Rings */}
                    {[...Array(8)].map((_, i) => (
                      <div
                        key={i}
                        className="absolute inset-0 rounded-full border-2 border-blue-400/30"
                        style={{
                          transform: `scale(${1 - i * 0.12}) rotateX(${i * 15}deg) rotateY(${i * 10}deg)`,
                          borderColor: `rgba(${59 + i * 10}, ${130 + i * 20}, ${246 - i * 10}, ${0.3 - i * 0.03})`,
                        }}
                      />
                    ))}

                    {/* Inner Glow */}
                    <div className="flex absolute inset-0 justify-center items-center">
                      <div className="w-32 h-32 bg-gradient-to-br from-cyan-300 via-blue-300 to-blue-400 rounded-full opacity-80 blur-xl" />
                      <div className="absolute w-20 h-20 bg-white rounded-full opacity-60 blur-md" />
                    </div>

                    {/* Spiral Particles */}
                    {[...Array(12)].map((_, i) => (
                      <div
                        key={`particle-${i}`}
                        className="absolute w-2 h-2 bg-blue-400 rounded-full opacity-60"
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
            <div className="space-y-4 text-center">
              <h1 className="text-4xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-blue-400 via-blue-500 to-cyan-500 drop-shadow-lg md:text-5xl">
                {isForgotPassword ? 'Secure Recovery' : 'Enhance Security'}
              </h1>
              <p className="mx-auto max-w-md text-lg text-gray-400">
                {isForgotPassword 
                  ? 'We use multi-layered encryption to ensure your account remains under your control.' 
                  : 'Keeping your credentials fresh is the first line of defense in the digital canvas.'}
              </p>
            </div>
          </div>

          {/* ==============================================================
              RIGHT SECTION — Form
          ============================================================== */}
          <div className="mx-auto w-full max-w-md">
            <div className="bg-[#1a1a1a]/50 backdrop-blur-xl rounded-3xl p-8 border border-gray-800/50 shadow-2xl">

              {/* Logo */}
              <div className="flex gap-3 items-center mb-8 cursor-pointer group" onClick={() => navigate('/')}>
                <div className="flex justify-center items-center w-12 h-12 bg-blue-500 rounded-2xl shadow-lg transition-transform group-hover:scale-110">
                  <Sparkles className="w-7 h-7 text-white" />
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
                  <div className="flex gap-3 items-center">
                    <div className="flex justify-center items-center w-6 h-6 bg-red-500 rounded-full shadow-lg shadow-red-500/50">
                      <span className="text-xs font-black text-white">!</span>
                    </div>
                    <p className="text-sm font-bold tracking-wide text-red-500 uppercase">{error}</p>
                  </div>
                </div>
              )}

              {success && (
                <div className="p-4 mb-6 rounded-xl border duration-300 bg-green-500/20 border-green-500 animate-in fade-in slide-in-from-top-2 shadow-[0_0_15px_rgba(34,197,94,0.2)]">
                  <div className="flex gap-3 items-center">
                    <div className="flex justify-center items-center w-6 h-6 bg-green-500 rounded-full shadow-lg shadow-green-500/50">
                      <ShieldCheck className="w-4 h-4 text-white" />
                    </div>
                    <p className="text-sm font-bold tracking-wide text-green-500 uppercase">{success}</p>
                  </div>
                </div>
              )}

              {/* Form */}
              <form onSubmit={handleSubmit} className="space-y-6">
                
                {/* User ID */}
                <div>
                  <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">
                    User ID / Email
                  </label>
                  <div className="relative">
                    <User className="absolute left-4 top-1/2 text-gray-500 -translate-y-1/2" size={20} />
                    <input
                      type="text"
                      value={userId}
                      onChange={(e) => handleInputChange('userId', e.target.value)}
                      placeholder="creator@aakaar.io"
                      className={`w-full bg-[#0d0d0d] border rounded-xl pl-12 pr-4 py-3.5 text-gray-300 focus:outline-none transition-all duration-300 ${
                        invalidFields.includes('userId') 
                          ? 'border-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]' 
                          : 'border-gray-700 focus:border-blue-500'
                      }`}
                    />
                  </div>
                </div>

                {/* New Password */}
                <div>
                  <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">
                    New Password
                  </label>
                  <div className="relative">
                    <Lock className="absolute left-4 top-1/2 text-gray-500 -translate-y-1/2" size={20} />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => handleInputChange('newPassword', e.target.value)}
                      placeholder="••••••••"
                      className={`w-full bg-[#0d0d0d] border rounded-xl pl-12 pr-12 py-3.5 text-gray-300 focus:outline-none transition-all duration-300 ${
                        invalidFields.includes('newPassword') 
                          ? 'border-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]' 
                          : 'border-gray-700 focus:border-blue-500'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-4 top-1/2 text-gray-500 transition-colors -translate-y-1/2 hover:text-gray-300"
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
                    <ShieldCheck className="absolute left-4 top-1/2 text-gray-500 -translate-y-1/2" size={20} />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => handleInputChange('confirmPassword', e.target.value)}
                      placeholder="••••••••"
                      className={`w-full bg-[#0d0d0d] border rounded-xl pl-12 pr-4 py-3.5 text-gray-300 focus:outline-none transition-all duration-300 ${
                        invalidFields.includes('confirmPassword') 
                          ? 'border-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]' 
                          : 'border-gray-700 focus:border-blue-500'
                      }`}
                    />
                  </div>
                </div>

                {/* 2FA Code */}
                <div>
                  <label className="block mb-2 text-sm font-medium tracking-wide text-gray-400 uppercase">
                    2FA Code
                  </label>
                  <div className="relative">
                    <KeyRound className="absolute left-4 top-1/2 text-gray-500 -translate-y-1/2" size={20} />
                    <input
                      type="text"
                      maxLength="6"
                      value={twoFACode}
                      onChange={(e) => handleInputChange('twoFACode', e.target.value)}
                      placeholder="000000"
                      className={`w-full bg-[#0d0d0d] border rounded-xl pl-12 pr-4 py-3.5 text-gray-300 focus:outline-none transition-all duration-300 tracking-widest ${
                        invalidFields.includes('twoFACode') 
                          ? 'border-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]' 
                          : 'border-gray-700 focus:border-blue-500'
                      }`}
                    />
                  </div>
                </div>

                {/* Submit */}
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full bg-gradient-to-r from-blue-600 to-cyan-500 text-white font-semibold py-3.5 rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-blue-500/25 transition-all hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed group"
                >
                  {isLoading ? (
                    <div className="w-6 h-6 rounded-full border-2 animate-spin border-white/30 border-t-white" />
                  ) : (
                    <>
                      {isForgotPassword ? 'Reset Password' : 'Update Password'}
                      <ArrowRight size={20} className="transition-transform group-hover:translate-x-1" />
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

      {/* Decorative Background Elements */}
      <div className="overflow-hidden fixed inset-0 pointer-events-none -z-10">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-blue-600/10 rounded-full blur-[120px]"></div>
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-cyan-600/10 rounded-full blur-[120px]"></div>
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
    </motion.div>
  );
}
