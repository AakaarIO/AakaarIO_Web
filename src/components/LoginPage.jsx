import React, { useState } from 'react';
import { Eye, EyeOff, ArrowRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export default function LoginPage() {
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);

  const handleSignIn = (e) => {
    e.preventDefault();
    console.log('Sign in clicked');
  };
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
    <polyline points="16 18 22 12 16 6"></polyline>
    <polyline points="8 6 2 12 8 18"></polyline>
  </svg>
);
  return (
    <div className="min-h-screen bg-gradient-to-br from-[#1a0b2e] via-[#2d1b4e] to-[#1a0b2e] flex items-center justify-center p-4">
      <div className="w-full max-w-6xl grid md:grid-cols-2 gap-8 items-center">
        {/* Left Side - 3D Visual */}
        <div className="flex flex-col items-center justify-center space-y-8">
          <div className="relative w-full max-w-md aspect-square flex items-center justify-center">
            {/* Animated Sphere */}
            <div className="relative w-96 h-96">
              <div className="absolute inset-0 bg-gradient-to-br from-purple-600 via-fuchsia-500 to-cyan-400 rounded-full opacity-20 blur-3xl animate-pulse"></div>
              <div className="absolute inset-8 bg-gradient-conic from-purple-500 via-fuchsia-500 to-cyan-400 rounded-full opacity-30 blur-2xl"></div>
              
              {/* Central Sphere */}
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="relative w-80 h-80">
                  {/* Outer rings */}
                  {[...Array(8)].map((_, i) => (
                    <div
                      key={i}
                      className="absolute inset-0 border-2 border-purple-400/30 rounded-full"
                      style={{
                        transform: `scale(${1 - i * 0.12}) rotateX(${i * 15}deg) rotateY(${i * 10}deg)`,
                        borderColor: `rgba(${168 + i * 10}, ${85 + i * 20}, ${247 - i * 10}, ${0.3 - i * 0.03})`
                      }}
                    ></div>
                  ))}
                  
                  {/* Inner glow */}
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="w-32 h-32 bg-gradient-to-br from-cyan-300 via-purple-300 to-fuchsia-400 rounded-full blur-xl opacity-80"></div>
                    <div className="absolute w-20 h-20 bg-white rounded-full blur-md opacity-60"></div>
                  </div>
                  
                  {/* Spiral particles */}
                  {[...Array(12)].map((_, i) => (
                    <div
                      key={`particle-${i}`}
                      className="absolute w-2 h-2 bg-purple-400 rounded-full opacity-60"
                      style={{
                        top: '50%',
                        left: '50%',
                        transform: `rotate(${i * 30}deg) translateX(${100 + Math.sin(i) * 20}px)`,
                        animation: `float ${3 + i * 0.2}s ease-in-out infinite`
                      }}
                    ></div>
                  ))}
                </div>
              </div>
            </div>
          </div>
          
          <div className="text-center space-y-4">
            <h1 className="text-4xl md:text-5xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 via-purple-500 to-pink-500 drop-shadow-lg">
              Create Without Limits
            </h1>
            <p className="text-gray-400 text-lg max-w-md mx-auto">
              Transform your raw ideas into fluid, living digital realities with our morphing design engine.
            </p>
          </div>
        </div>

        {/* Right Side - Login Form */}
        <div className="w-full max-w-md mx-auto">
          <div className="bg-[#1a1a1a]/50 backdrop-blur-xl rounded-3xl p-8 border border-gray-800/50 shadow-2xl">
            {/* Logo */}
            <div className="flex items-center gap-3 mb-8">
              <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-purple-600 rounded-xl flex items-center justify-center">
                 <CodeIcon className="h-5 w-5 text-white" />
              </div>
              <span className="text-white text-xl font-semibold">DevGenius AI</span>
            </div>

            {/* Welcome Text */}
            <div className="mb-8">
              <h2 className="text-3xl font-bold text-white mb-2">Welcome Back</h2>
              <p className="text-gray-400">Enter your credentials to continue creating.</p>
            </div>

            {/* Form */}
            <div className="space-y-6">
              {/* Email Input */}
              <div>
                <label className="block text-gray-400 text-sm font-medium mb-2 uppercase tracking-wide">
                  Email Address
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-[#0d0d0d] border border-gray-700 rounded-xl px-4 py-3.5 text-gray-300 focus:outline-none focus:border-purple-500 transition-colors"
                  placeholder="creator@devgeniusai.com"
                />
              </div>

              {/* Password Input */}
              <div>
                <label className="block text-gray-400 text-sm font-medium mb-2 uppercase tracking-wide">
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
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

              {/* Remember Me & Forgot Password */}
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 rounded border-gray-600 bg-[#0d0d0d] text-purple-600 focus:ring-0 focus:ring-offset-0"
                  />
                  <span className="text-gray-400 text-sm">Remember me</span>
                </label>
                <button onClick={() => {}} className="text-gray-400 text-sm hover:text-purple-400 transition-colors">
                  Forgot Password?
                </button>
              </div>

              {/* Sign In Button */}
              <button
                onClick={handleSignIn}
                className="w-full bg-gradient-to-r from-purple-600 via-fuchsia-500 to-cyan-500 hover:from-purple-500 hover:via-fuchsia-400 hover:to-cyan-400 text-white font-semibold py-3.5 rounded-xl transition-all duration-300 flex items-center justify-center gap-2 shadow-lg shadow-purple-500/25"
              >
                Sign In
                <ArrowRight size={20} />
              </button>

              {/* Divider */}
              <div className="relative my-6">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-gray-700"></div>
                </div>
                <div className="relative flex justify-center text-sm">
                  <span className="px-4 bg-[#1a1a1a] text-gray-500 uppercase text-xs tracking-wider">
                    Or login with
                  </span>
                </div>
              </div>

              {/* Social Login Buttons */}
              <div className="grid grid-cols-3 gap-4">
                <button
                  onClick={() => {}}
                  className="bg-[#0d0d0d] border border-gray-700 hover:border-gray-600 rounded-xl py-3 flex items-center justify-center transition-colors"
                >
                  <svg className="w-5 h-5 text-gray-400" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                  </svg>
                </button>
                <button
                  onClick={() => {}}
                  className="bg-[#0d0d0d] border border-gray-700 hover:border-gray-600 rounded-xl py-3 flex items-center justify-center transition-colors"
                >
                  <svg className="w-5 h-5 text-gray-400" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M22.46 6c-.85.38-1.78.64-2.75.76 1-.6 1.76-1.55 2.12-2.68-.93.55-1.96.95-3.06 1.17-.88-.94-2.13-1.53-3.51-1.53-2.66 0-4.81 2.15-4.81 4.81 0 .38.04.75.13 1.1-4-.2-7.54-2.12-9.92-5.04-.42.72-.66 1.55-.66 2.44 0 1.67.85 3.14 2.14 4-.79-.03-1.53-.24-2.18-.6v.06c0 2.33 1.66 4.28 3.86 4.72-.4.11-.83.17-1.27.17-.31 0-.62-.03-.92-.08.62 1.94 2.43 3.36 4.57 3.4-1.67 1.31-3.78 2.09-6.07 2.09-.39 0-.78-.02-1.17-.07 2.18 1.4 4.77 2.21 7.55 2.21 9.05 0 14-7.5 14-14 0-.21 0-.42-.02-.63.96-.69 1.8-1.56 2.46-2.55z"/>
                  </svg>
                </button>
                <button
                  onClick={() => {}}
                  className="bg-[#0d0d0d] border border-gray-700 hover:border-gray-600 rounded-xl py-3 flex items-center justify-center transition-colors"
                >
                  <svg className="w-5 h-5 text-gray-400" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z"/>
                  </svg>
                </button>
              </div>

              {/* Sign Up Link */}
              <p className="text-center text-gray-400 text-sm">
                New to DevGenius AI?{' '}
                <button onClick={() => navigate('/signup')} className="text-purple-400 hover:text-purple-300 font-medium transition-colors">
                  Start creating
                </button>
              </p>
            </div>
          </div>
        </div>
      </div>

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