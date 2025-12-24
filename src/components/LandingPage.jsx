import React, { useState, useEffect } from 'react';
// Import framer-motion for animations
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
// --- Icon Components (Replaced lucide-react imports) ---

const SunIcon = ({ className }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
  >
    <path d="M12 2.25a.75.75 0 01.75.75v2.25a.75.75 0 01-1.5 0V3a.75.75 0 01.75-.75zM7.5 12a4.5 4.5 0 119 0 4.5 4.5 0 01-9 0zM18.894 6.166a.75.75 0 00-1.06-1.06l-1.591 1.59a.75.75 0 101.06 1.061l1.591-1.59zM21.75 12a.75.75 0 01-.75.75h-2.25a.75.75 0 010-1.5H21a.75.75 0 01.75.75zM17.834 18.894a.75.75 0 001.06-1.06l-1.59-1.591a.75.75 0 10-1.061 1.06l1.59 1.591zM12 18a.75.75 0 01.75.75v2.25a.75.75 0 01-1.5 0V18.75a.75.75 0 01.75-.75zM5.106 17.834a.75.75 0 001.06 1.06l1.591-1.59a.75.75 0 00-1.06-1.061l-1.591 1.59zM3 12a.75.75 0 01.75-.75h2.25a.75.75 0 010 1.5H3.75A.75.75 0 013 12zM6.166 5.106a.75.75 0 00-1.06 1.06l1.59 1.591a.75.75 0 101.061-1.06l-1.59-1.591z" />
  </svg>
);

const MoonIcon = ({ className }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
  >
    <path
      fillRule="evenodd"
      d="M9.528 1.718a.75.75 0 01.162.819A8.97 8.97 0 009 6.75a8.97 8.97 0 009 9 8.97 8.97 0 004.212-.69a.75.75 0 01.162.819A11.25 11.25 0 0112 21.75a11.25 11.25 0 01-11.25-11.25 11.25 11.25 0 019.528-9.812z"
      clipRule="evenodd"
    />
  </svg>
);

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

const LayersIcon = ({ className }) => (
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
    <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
    <polyline points="2 17 12 22 22 17"></polyline>
    <polyline points="2 12 12 17 22 12"></polyline>
  </svg>
);

const ZapIcon = ({ className }) => (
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
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon>
  </svg>
);

const DatabaseIcon = ({ className }) => (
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
    <ellipse cx="12" cy="5" rx="9" ry="3"></ellipse>
    <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path>
    <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path>
  </svg>
);

const GlobeIcon = ({ className }) => (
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
    <circle cx="12" cy="12" r="10"></circle>
    <line x1="2" y1="12" x2="22" y2="12"></line>
    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>
  </svg>
);

const CheckCircle2Icon = ({ className }) => (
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
    <path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z"></path>
    <path d="m9 12 2 2 4-4"></path>
  </svg>
);

const ChevronRightIcon = ({ className }) => (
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
    <polyline points="9 18 15 12 9 6"></polyline>
  </svg>
);

// --- Main App Component (Renamed from LandingPage to App) ---

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [activeIndustry, setActiveIndustry] = useState('E-commerce');
  const [mounted, setMounted] = useState(false);
  const navigate = useNavigate();
  useEffect(() => {
    setMounted(true);

    // Check the system preference on initial load

    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    setDarkMode(prefersDark);

    // Inject Tailwind config for dark mode 'class' strategy

    if (typeof window !== 'undefined' && !document.getElementById('tailwind-dark-mode-config')) {
      const script = document.createElement('script');
      script.id = 'tailwind-dark-mode-config';

      // This config tells Tailwind to use the 'dark' class on the <html> tag

      script.innerHTML = `
        tailwind.config = {
          darkMode: 'class', // This is the crucial part
          theme: {
            extend: {
              fontFamily: {
                'sans': ['Inter', 'sans-serif'], // Add a default font
              },
            }
          }
        }
      `;
      document.head.appendChild(script);

      // Add default font
      const fontLink = document.createElement('link');
      fontLink.href = "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap";
      fontLink.rel = "stylesheet";

      if (!document.querySelector(`link[href="${fontLink.href}"]`)) {
        document.head.appendChild(fontLink);
      }

      // Force Tailwind to re-process styles after config injection
      // This is a necessary hack for this playground environment
      setTimeout(() => {
        if (window.tailwind) {
          const newStyle = document.createElement('style');
          // Fix: Use a proper template literal (backticks) without escaping them
          newStyle.innerHTML = `
            @tailwind base;
            @tailwind components;
            @tailwind utilities;
          `;
          document.head.appendChild(newStyle);
        }
      }, 50); // Lowered delay to 50ms as requested
    }
  }, []); // Empty dependency array, runs only once

  useEffect(() => {
    if (mounted) {
      if (darkMode) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    }
  }, [darkMode, mounted]);

  const industries = ['E-commerce', 'SaaS', 'Portfolio', 'Blog', 'Dashboard'];

  const techStacks = [
    { name: 'React', icon: CodeIcon, color: 'text-blue-500' },
    { name: 'Node.js', icon: LayersIcon, color: 'text-green-500' },
    { name: 'MongoDB', icon: DatabaseIcon, color: 'text-green-600' },
    { name: 'Express', icon: GlobeIcon, color: 'text-gray-500' },
  ];

  const moodBoards = [
    {
      title: 'Modern Dashboard',
      category: 'SaaS',
      image: 'https://placehold.co/400x300/5B21B6/FFFFFF?text=SaaS+Dashboard',
    },
    {
      title: 'E-commerce Store',
      category: 'E-commerce',
      image: 'https://placehold.co/400x300/D97706/FFFFFF?text=E-commerce',
    },
    {
      title: 'Creative Portfolio',
      category: 'Portfolio',
      image: 'https://placehold.co/400x300/059669/FFFFFF?text=Portfolio',
    },
    {
      title: 'Blog Platform',
      category: 'Blog',
      image: 'https://placehold.co/400x300/DB2777/FFFFFF?text=Blog',
    },
    {
      title: 'Analytics Dashboard',
      category: 'Dashboard',
      image: 'https://placehold.co/400x300/4F46E5/FFFFFF?text=Dashboard',
    },
    {
      title: 'Landing Page',
      category: 'SaaS',
      image: 'https://placehold.co/400x300/6D28D9/FFFFFF?text=Landing+Page',
    },
  ];

  const steps = [
    { number: 1, title: 'Describe Your Project', active: true },
    { number: 2, title: 'Select Tech Stack', active: true },
    { number: 3, title: 'Generate Full-Stack App', active: false },
  ];

  const testimonials = [
    {
      name: 'Alex Johnson',
      role: 'Founder, TechStartup',
      image: 'https://placehold.co/150x150/E0E7FF/4338CA?text=AJ',
      text: 'This AI platform cut our development time from weeks to hours. The generated code is clean, production-ready, and exactly what we needed.',
    },
    {
      name: 'Sarah Chen',
      role: 'Lead Developer, WebCo',
      image: 'https://placehold.co/150x150/FBCFE8/9D174D?text=SC',
      text: 'Incredible tool! It handles both frontend and backend seamlessly. The MERN stack implementation is robust and scalable.',
    },
    {
      name: 'Marcus Thompson',
      role: 'Product Manager, StartupHub',
      image: 'https://placehold.co/150x150/D1FAE5/065F46?text=MT',
      text: 'From idea to deployment in record time. This platform is a game-changer for rapid prototyping and MVP development.',
    },
  ];

  if (!mounted) {
    return null;
  }

  return (
    <div className="min-h-screen bg-gray-50 font-sans text-gray-900 antialiased dark:bg-gray-900 dark:text-white transition-colors duration-500">

  {/* ==============================================================
      NAVBAR
      - Sticky top navigation
      - Brand identity
      - Primary navigation links
      - Theme toggle (dark / light)
      - Authentication entry points
============================================================== */}

      <motion.div
        initial={{ y: -100, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.6, ease: 'easeOut' }}
      >
        <nav className="sticky top-0 z-50 bg-white/90 backdrop-blur-md dark:border-gray-800 dark:bg-gray-900/90 transition-colors duration-500">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex h-16 items-center justify-between">

       {/* ----------------------------------------------------------
            Brand Logo & Name
        ---------------------------------------------------------- */}

              <motion.div
                className="flex items-center gap-3"
                whileHover={{ scale: 1.05 }}
                transition={{ duration: 0.2 }}
              >
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-purple-600">
                  <CodeIcon className="h-5 w-5 text-white" />
                </div>
                <span className="text-xl font-bold text-gray-900 dark:text-white">
                  DevGenius AI
                </span>
              </motion.div>


       {/* ----------------------------------------------------------
            Primary Navigation
        ---------------------------------------------------------- */}

              <div className="hidden items-center gap-8 md:flex">
                <a
                  href="#features"
                  className="text-sm font-medium text-gray-600 transition-colors duration-300 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
                >
                  Features
                </a>
                <a
                  href="#inspiration"
                  className="text-sm font-medium text-gray-600 transition-colors duration-300 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
                >
                  Inspiration
                </a>
                <a
                  href="#process"
                  className="text-sm font-medium text-gray-600 transition-colors duration-300 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
                >
                  Process
                </a>
                <a
                  href="#testimonials"
                  className="text-sm font-medium text-gray-600 transition-colors duration-300 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
                >
                  Testimonials
                </a>
              </div>

        {/* ----------------------------------------------------------
                    Action Buttons (Theme + Auth)
        ---------------------------------------------------------- */}

              <div className="flex items-center gap-4">
                <button
                  onClick={() => setDarkMode(!darkMode)}
                  className="rounded-lg bg-gray-100 p-2 transition-all duration-300 hover:scale-110 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700"
                  aria-label="Toggle theme"
                >
                  {darkMode ? (
                    <SunIcon className="h-5 w-5 text-yellow-500" />
                  ) : (
                    <MoonIcon className="h-5 w-5 text-gray-700" />
                  )}
                </button>

                <button className="rounded-full bg-gradient-to-r from-blue-600 to-purple-600 px-6 py-2 text-sm font-semibold text-white transition-all duration-300 hover:scale-105 hover:shadow-lg">
                  Start Building
                </button>
                <button onClick={() => navigate('/login')} className="rounded-full bg-gradient-to-r from-blue-600 to-purple-600 px-6 py-2 text-sm font-semibold text-white transition-all duration-300 hover:scale-105 hover:shadow-lg">
                  Login
                </button>
              </div>
            </div>
          </div>
        </nav>
      </motion.div>

      {/* ==========================================================
         HERO SECTION
         - Primary value proposition
         - AI website generation message
         - Call-to-action buttons
         - Live AI generation preview
      ============================================================== */}


      <section className="overflow-hidden px-4 py-20 sm:px-6 sm:py-32 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-2">
            <motion.div
              className="text-center lg:text-left"
              initial={{ x: -100, opacity: 0 }}
              whileInView={{ x: 0, opacity: 1 }}
              viewport={{ once: true }}
              transition={{ duration: 0.8, delay: 0.2 }}
            >
              <motion.div
                className="mb-6 inline-flex items-center gap-2 rounded-full bg-blue-100 px-4 py-2 text-sm font-medium text-blue-600 dark:bg-blue-900/30 dark:text-blue-400"
                initial={{ scale: 0 }}
                whileInView={{ scale: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: 0.3 }}
              >
                <ZapIcon className="h-4 w-4" />
                AI-Powered Full-Stack Development
              </motion.div>

              <motion.h1
                className="mb-6 text-4xl font-bold leading-tight text-gray-900 dark:text-white sm:text-5xl lg:text-6xl"
                initial={{ y: 50, opacity: 0 }}
                whileInView={{ y: 0, opacity: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 0.8, delay: 0.4 }}
              >
                Build Complete Applications in Minutes
              </motion.h1>

              <motion.p
                className="mb-8 max-w-2xl text-lg text-gray-600 dark:text-gray-300"
                initial={{ y: 50, opacity: 0 }}
                whileInView={{ y: 0, opacity: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 0.8, delay: 0.5 }}
              >
                Describe your project, select your tech stack, and let AI
                generate production-ready frontend and backend code. From React
                to Node.js, we handle it all.
              </motion.p>

              <motion.div
                className="flex flex-col gap-4 sm:flex-row justify-center lg:justify-start"
                initial={{ y: 50, opacity: 0 }}
                whileInView={{ y: 0, opacity: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 0.8, delay: 0.6 }}
              >
                <button className="flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-blue-600 to-purple-600 px-8 py-4 text-base font-semibold text-white transition-all duration-300 hover:scale-105 hover:shadow-xl">
                  Generate Your App
                  <ChevronRightIcon className="h-5 w-5" />
                </button>
                <button className="rounded-full border border-gray-300 bg-white px-8 py-4 text-base font-semibold text-gray-900 transition-all duration-300 hover:scale-105 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-white dark:hover:bg-gray-700">
                  View Examples
                </button>
              </motion.div>
            </motion.div>

            <motion.div
              className="relative"
              initial={{ x: 100, opacity: 0 }}
              whileInView={{ x: 0, opacity: 1 }}
              viewport={{ once: true }}
              transition={{ duration: 0.8, delay: 0.2 }}
            >
              <div className="animate-pulse absolute inset-0 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 opacity-20 blur-3xl"></div>
              <motion.div
                className="relative rounded-2xl border border-gray-200 bg-white p-8 shadow-2xl dark:border-gray-700 dark:bg-gray-800"
                whileHover={{ scale: 1.02 }}
                transition={{ duration: 0.3 }}
              >
                <div className="mb-4 flex items-center gap-2">
                  <div className="h-3 w-3 rounded-full bg-red-500"></div>
                  <div className="h-3 w-3 rounded-full bg-yellow-500"></div>
                  <div className="h-3 w-3 rounded-full bg-green-500"></div>
                </div>
                <div className="space-y-3">
                  <div className="flex items-start gap-3">
                    <span className="font-mono text-sm text-purple-600 dark:text-purple-400">
                      →
                    </span>
                    <p className="text-sm text-gray-700 dark:text-gray-300">
                      Build an e-commerce store with user authentication...
                    </p>
                  </div>
                  <div className="ml-6 space-y-2">
                    <div className="animate-pulse h-2 w-3/4 rounded-full bg-gradient-to-r from-blue-500 to-purple-600"></div>
                    <div className="h-2 w-full rounded-full bg-gray-200 dark:bg-gray-700"></div>
                    <div className="h-2 w-5/6 rounded-full bg-gray-200 dark:bg-gray-700"></div>
                  </div>
                  <div className="flex items-center gap-2 pt-2 text-sm text-green-600 dark:text-green-400">
                    <CheckCircle2Icon className="h-4 w-4" />
                    <span className="font-medium">Generated successfully!</span>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* Tech Stack Features */}

      <section
        id="features"
        className="bg-white px-4 py-20 transition-colors duration-500 dark:bg-gray-800/50 sm:px-6 lg:px-8"
      >
        <div className="mx-auto max-w-7xl">
          <motion.div
            className="mb-16 text-center"
            initial={{ y: 50, opacity: 0 }}
            whileInView={{ y: 0, opacity: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
          >
            <h2 className="mb-4 text-3xl font-bold text-gray-900 dark:text-white sm:text-4xl lg:text-5xl">
              Design for Tomorrow, Today
            </h2>
            <p className="mx-auto max-w-3xl text-lg text-gray-600 dark:text-gray-300">
              Our AI understands modern development patterns and generates code
              using the latest technologies and best practices.
            </p>
          </motion.div>

          <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
            {techStacks.map((tech, idx) => (
              <motion.div
                key={idx}
                className="cursor-pointer rounded-xl border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-800"
                initial={{ y: 50, opacity: 0 }}
                whileInView={{ y: 0, opacity: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: idx * 0.1 }}
                whileHover={{ y: -10, scale: 1.05 }}
              >
                <tech.icon className={`mb-4 h-12 w-12 ${tech.color}`} />
                <h3 className="mb-2 text-lg font-semibold text-gray-900 dark:text-white">
                  {tech.name}
                </h3>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  Production-ready code
                </p>
              </motion.div>
            ))}
          </div>

          <motion.div
            className="mt-16 rounded-2xl border border-gray-200 bg-gradient-to-r from-blue-50 to-purple-50 p-8 dark:border-gray-700 dark:from-gray-800 dark:to-gray-900"
            initial={{ scale: 0.9, opacity: 0 }}
            whileInView={{ scale: 1, opacity: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, delay: 0.2 }}
          >
            <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
              {[
                { value: '10K+', label: 'Apps Generated' },
                { value: '95%', label: 'Code Quality Score' },
                { value: '50+', label: 'Tech Stacks Supported' },
              ].map((stat, idx) => (
                <motion.div
                  key={idx}
                  className="text-center"
                  initial={{ scale: 0 }}
                  whileInView={{ scale: 1 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.5, delay: 0.3 + idx * 0.1 }}
                >
                  <div
                    className={`mb-2 text-4xl font-bold ${
                      idx === 0
                        ? 'text-blue-600 dark:text-blue-400'
                        : idx === 1
                        ? 'text-purple-600 dark:text-purple-400'
                        : 'text-green-600 dark:text-green-400'
                    }`}
                  >
                    {stat.value}
                  </div>
                  <p className="text-gray-600 dark:text-gray-300">
                    {stat.label}
                  </p>
                </motion.div>
              ))}
            </div>
          </motion.div>
        </div>
      </section>

      {/* Inspiration Gallery */}
      <section id="inspiration" className="px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <motion.div
            className="mb-12 text-center"
            initial={{ y: 50, opacity: 0 }}
            whileInView={{ y: 0, opacity: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
          >
            <h2 className="mb-4 text-3xl font-bold text-gray-900 dark:text-white sm:text-4xl lg:text-5xl">
              Endless Inspiration, Instantly
            </h2>
            <p className="mx-auto max-w-3xl text-lg text-gray-600 dark:text-gray-300">
              Our AI generates unique project templates from any industry,
              sparking your creativity and accelerating your development
              process.
            </p>
          </motion.div>

          <motion.div
            className="mb-12 flex flex-wrap justify-center gap-3"
            initial={{ y: 30, opacity: 0 }}
            whileInView={{ y: 0, opacity: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
          >
            {industries.map((industry, idx) => (
              <motion.button
                key={industry}
                onClick={() => setActiveIndustry(industry)}
                className={`rounded-full px-5 py-2 text-sm font-medium transition-all duration-300 ${
                  activeIndustry === industry
                    ? 'scale-105 bg-gradient-to-r from-blue-600 to-purple-600 text-white shadow-lg'
                    : 'bg-gray-200 text-gray-700 hover:bg-gray-300 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'
                }`}
                initial={{ scale: 0 }}
                whileInView={{ scale: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 0.3, delay: idx * 0.05 }}
                whileHover={{ scale: 1.1 }}
              >
                {industry}
              </motion.button>
            ))}
          </motion.div>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {moodBoards.map((board, idx) => (
              <motion.div
                key={idx}
                className="group cursor-pointer"
                initial={{ y: 50, opacity: 0 }}
                whileInView={{ y: 0, opacity: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: idx * 0.1 }}
                whileHover={{ y: -10 }}
              >
                <div className="relative aspect-video overflow-hidden rounded-xl bg-gray-200 dark:bg-gray-800">
                  <img
                    src={board.image}
                    alt={board.title}
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-110"
                    onError={(e) => {
                      e.target.src = `https://placehold.co/400x300/E0E7FF/4338CA?text=Image+Error`;
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100">
                    <div className="absolute bottom-4 left-4 right-4">
                      <h3 className="text-lg font-semibold text-white">
                        {board.title}
                      </h3>
                      <p className="text-sm text-gray-300">
                        {board.category}
                      </p>
                    </div>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* Process Timeline */}
      
      <section
        id="process"
        className="bg-white px-4 py-20 transition-colors duration-500 dark:bg-gray-800/50 sm:px-6 lg:px-8"
      >
        <div className="mx-auto max-w-5xl">
          <motion.div
            className="mb-16 text-center"
            initial={{ y: 50, opacity: 0 }}
            whileInView={{ y: 0, opacity: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
          >
            <h2 className="mb-4 text-3xl font-bold text-gray-900 dark:text-white sm:text-4xl lg:text-5xl">
              Get Started in 3 Simple Steps
            </h2>
            <p className="text-lg text-gray-600 dark:text-gray-300">
              From concept to production-ready code in minutes
            </p>
          </motion.div>

          <motion.div
            className="relative"
            initial={{ scale: 0.8, opacity: 0 }}
            whileInView={{ scale: 1, opacity: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
          >
            <div className="absolute left-0 top-5 h-0.5 w-full bg-gray-200 dark:bg-gray-700"></div>
            <div className="absolute left-0 top-5 h-0.5 w-2/3 bg-gradient-to-r from-blue-600 to-purple-600"></div>

            <div className="relative flex justify-between">
              {steps.map((step, idx) => (
                <motion.div
                  key={idx}
                  className="flex w-1/3 flex-col items-center"
                  initial={{ scale: 0, opacity: 0 }}
                  whileInView={{ scale: 1, opacity: 1 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.5, delay: idx * 0.2 }}
                >
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-full font-bold text-white ring-4 ring-white dark:ring-gray-800/50 ${
                      step.active
                        ? 'bg-gradient-to-r from-blue-600 to-purple-600'
                        : 'bg-gray-300 dark:bg-gray-700'
                    }`}
                  >
                    {step.number}
                  </div>
                  <p
                    className={`mt-4 text-center text-sm font-semibold ${
                      step.active
                        ? 'text-gray-900 dark:text-white'
                        : 'text-gray-500 dark:text-gray-400'
                    }`}
                  >
                    {step.title}
                  </p>
                </motion.div>
              ))}
            </div>
          </motion.div>
        </div>
      </section>

      {/* Testimonials */}
      <section id="testimonials" className="px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <motion.div
            className="mb-16 text-center"
            initial={{ y: 50, opacity: 0 }}
            whileInView={{ y: 0, opacity: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
          >
            <h2 className="mb-4 text-3xl font-bold text-gray-900 dark:text-white sm:text-4xl lg:text-5xl">
              Trusted by Developers Worldwide
            </h2>
            <p className="text-lg text-gray-600 dark:text-gray-300">
              Join thousands of developers building faster with AI
            </p>
          </motion.div>

          <div className="grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-3">
            {testimonials.map((testimonial, idx) => (
              <motion.div
                key={idx}
                className="cursor-pointer rounded-xl border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-800"
                initial={{ y: 50, opacity: 0 }}
                whileInView={{ y: 0, opacity: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: idx * 0.1 }}
                whileHover={{ y: -10, scale: 1.02 }}
              >
                <p className="mb-6 text-gray-600 dark:text-gray-300">
                  "{testimonial.text}"
                </p>
                <div className="flex items-center gap-4">
                  <img
                    src={testimonial.image}
                    alt={testimonial.name}
                    className="h-12 w-12 rounded-full"
                    onError={(e) => {
                      e.target.src = `https://placehold.co/150x150/E0E7FF/4338CA?text=User`;
                    }}
                  />
                  <div>
                    <p className="font-semibold text-gray-900 dark:text-white">
                      {testimonial.name}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      {testimonial.role}
                    </p>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-gray-200 bg-white transition-colors duration-500 dark:border-gray-800 dark:bg-gray-800/50">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <motion.div
            className="mb-12 text-center"
            initial={{ y: 50, opacity: 0 }}
            whileInView={{ y: 0, opacity: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
          >
            <h2 className="mb-4 text-3xl font-bold text-gray-900 dark:text-white sm:text-4xl">
              Ready to Build Your Next Project?
            </h2>
            <p className="mb-8 text-lg text-gray-600 dark:text-gray-300">
              Start creating production-ready full-stack applications today
            </p>
            <button className="rounded-full bg-gradient-to-r from-blue-600 to-purple-600 px-8 py-4 text-base font-semibold text-white transition-all duration-300 hover:scale-105 hover:shadow-xl">
              Start Building Free
            </button>
          </motion.div>

          <motion.div
            className="mb-12 grid grid-cols-2 gap-8 md:grid-cols-4"
            initial={{ y: 30, opacity: 0 }}
            whileInView={{ y: 0, opacity: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, delay: 0.2 }}
          >
            <div>
              <h3 className="mb-4 font-semibold text-gray-900 dark:text-white">
                Product
              </h3>
              <ul className="space-y-2 text-sm text-gray-600 dark:text-gray-400">
                <li>
                  <a href="#" className="transition-colors hover:text-gray-900 dark:hover:text-white">
                    Features
                  </a>
                </li>
                <li>
                  <a href="#" className="transition-colors hover:text-gray-900 dark:hover:text-white">
                    Pricing
                  </a>
                </li>
                <li>
                  <a href="#" className="transition-colors hover:text-gray-900 dark:hover:text-white">
                    Templates
                  </a>
                </li>
              </ul>
            </div>
            <div>
              <h3 className="mb-4 font-semibold text-gray-900 dark:text-white">
                Company
              </h3>
              <ul className="space-y-2 text-sm text-gray-600 dark:text-gray-400">
                <li>
                  <a href="#" className="transition-colors hover:text-gray-900 dark:hover:text-white">
                    About
                  </a>
                </li>
                <li>
                  <a href="#" className="transition-colors hover:text-gray-900 dark:hover:text-white">
                    Blog
                  </a>
                </li>
                <li>
                  <a href="#" className="transition-colors hover:text-gray-900 dark:hover:text-white">
                    Careers
                  </a>
                </li>
              </ul>
            </div>
            <div>
              <h3 className="mb-4 font-semibold text-gray-900 dark:text-white">
                Resources
              </h3>
              <ul className="space-y-2 text-sm text-gray-600 dark:text-gray-400">
                <li>
                  <a href="#" className="transition-colors hover:text-gray-900 dark:hover:text-white">
                    Documentation
                  </a>
                </li>
                <li>
                  <a href="#" className="transition-colors hover:text-gray-900 dark:hover:text-white">
                    Tutorials
                  </a>
                </li>
                <li>
                  <a href="#" className="transition-colors hover:text-gray-900 dark:hover:text-white">
                    Support
                  </a>
                </li>
              </ul>
            </div>
            <div>
              <h3 className="mb-4 font-semibold text-gray-900 dark:text-white">
                Legal
              </h3>
              <ul className="space-y-2 text-sm text-gray-600 dark:text-gray-400">
                <li>
                  <a href="#" className="transition-colors hover:text-gray-900 dark:hover:text-white">
                    Privacy
                  </a>
                </li>
                <li>
                  <a href="#" className="transition-colors hover:text-gray-900 dark:hover:text-white">
                    Terms
                  </a>
                </li>
                <li>
                  <a href="#" className="transition-colors hover:text-gray-900 dark:hover:text-white">
                    Security
                  </a>
                </li>
              </ul>
            </div>
          </motion.div>

          <div className="flex flex-col items-center gap-4 border-t border-gray-200 pt-8 dark:border-gray-700 sm:flex-row sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-purple-600">
                <CodeIcon className="h-5 w-5 text-white" />
              </div>
              <span className="text-sm text-gray-600 dark:text-gray-400">
                © {new Date().getFullYear()} DevGenius AI. All rights reserved.
              </span>
            </div>
            <div className="flex gap-6">
              <a
                href="#"
                className="text-gray-600 transition-colors hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
              >
                <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M22.46 6c-.77.35-1.6.58-2.46.67.88-.53 1.56-1.37 1.88-2.38-.83.49-1.74.85-2.7 1.04C18.4 4.5 17.1 4 15.78 4c-2.38 0-4.3 1.92-4.3 4.3 0 .34.04.67.11.98C8.28 9.09 5.11 7.38 2.97 4.79c-.32.55-.5 1.18-.5 1.85 0 1.49.76 2.81 1.91 3.58-.7-.02-1.37-.21-1.95-.54v.05c0 2.08 1.48 3.82 3.44 4.21a4.22 4.22 0 0 1-1.94.07 4.3 4.3 0 0 0 4.02 2.98c-1.47 1.15-3.32 1.83-5.33 1.83-.35 0-.69-.02-1.03-.06C2.74 19.31 5.38 20 8.28 20c7.55 0 11.68-6.25 11.68-11.68l-.01-.53c.8-.58 1.49-1.3 2.03-2.12z" />
                </svg>
              </a>
              <a
                href="#"
                className="text-gray-600 transition-colors hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
              >
                <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12 0C5.37 0 0 5.37 0 12c0 5.3 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61-.546-1.385-1.335-1.755-1.335-1.755-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 21.795 24 17.295 24 12c0-6.63-5.37-12-12-12" />
                </svg>
              </a>
              <a
                href="#"
                className="text-gray-600 transition-colors hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
              >
                <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M20 2H4a2 2 0 00-2 2v16a2 2 0 002 2h16a2 2 0 002-2V4a2 2 0 00-2-2zM8 18H5V9h3v9zm-1.5-10.5a1.5 1.5 0 110-3 1.5 1.5 0 010 3zM19 18h-3v-4.5c0-1.06-.02-2.42-1.5-2.42-1.5 0-1.73 1.18-1.73 2.34V18h-3V9h2.88v1.32h.04c.4-.76 1.37-1.55 2.83-1.55 3.03 0 3.59 1.99 3.59 4.58V18z" />
                </svg>
              </a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}






