/**
 * LandingPage.jsx
 * ----------------------------------------
 * Main landing page for IntelliCanva.
 * Showcases features, testimonials, and value proposition.
 * 
 * Tech Stack:
 * - React
 * - Tailwind CSS
 * - react-router-dom
 * - lucide-react icons
 */

import React, { useState, useEffect } from 'react';
// Import framer-motion for animations
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import Header from '../components/common/Header/Header';
import Footer from '../components/common/Footer/Footer';
// --- Icon Components (Replaced lucide-react imports) ---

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
  const [isGenerating, setIsGenerating] = useState(false);
  const navigate = useNavigate();
  useEffect(() => {
    setMounted(true);

    // Check the system preference on initial load
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    setDarkMode(prefersDark);

    // Add default font
    const fontLink = document.createElement('link');
    fontLink.href = "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap";
    fontLink.rel = "stylesheet";

    if (!document.querySelector(`link[href="${fontLink.href}"]`)) {
      document.head.appendChild(fontLink);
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
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3 }}
      className="min-h-screen font-sans antialiased text-gray-900 bg-gray-50 transition-colors duration-500 dark:bg-gray-900 dark:text-white"
    >

      <Header darkMode={darkMode} setDarkMode={setDarkMode} showNav={true} />

      <main>
        {/* ==========================================================
           HERO SECTION
           - Primary value proposition
           - AI website generation message
           - Call-to-action buttons
           - Live AI generation preview
        ============================================================== */}


        <section className="overflow-hidden px-4 py-20 sm:px-6 sm:py-32 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="grid grid-cols-1 gap-12 items-center lg:grid-cols-2">
            <motion.div
              className="text-center lg:text-left"
              initial={{ x: -100, opacity: 0 }}
              whileInView={{ x: 0, opacity: 1 }}
              viewport={{ once: true }}
              transition={{ duration: 0.8, delay: 0.2 }}
            >
              <motion.div
                className="inline-flex gap-2 items-center px-4 py-2 mb-6 text-sm font-medium text-blue-600 bg-blue-100 rounded-full dark:bg-blue-900/30 dark:text-blue-400"
                initial={{ scale: 0 }}
                whileInView={{ scale: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: 0.3 }}
              >
                <ZapIcon className="w-4 h-4" />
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
                className="flex flex-col gap-4 justify-center sm:flex-row lg:justify-start"
                initial={{ y: 50, opacity: 0 }}
                whileInView={{ y: 0, opacity: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 0.8, delay: 0.6 }}
              >
                <motion.button 
                  onClick={() => {
                    setIsGenerating(true);
                    setTimeout(() => {
                      navigate('/prompt-entry');
                    }, 600);
                  }}
                  whileTap={{ scale: 0.95 }}
                  className="flex overflow-hidden relative gap-2 justify-center items-center px-8 py-4 text-base font-semibold text-white bg-gradient-to-r from-blue-600 to-purple-600 rounded-full transition-all duration-300 cursor-pointer hover:scale-105 hover:shadow-xl group"
                >
                  <motion.div
                    initial={{ scale: 0, opacity: 1 }}
                    animate={isGenerating ? { scale: 2, opacity: 0 } : { scale: 0, opacity: 1 }}
                    transition={{ duration: 0.6 }}
                    className="absolute inset-0 bg-white rounded-full"
                  />
                  <motion.span
                    animate={isGenerating ? { opacity: 0 } : { opacity: 1 }}
                    className="flex relative gap-2 items-center"
                  >
                    Generate Your App
                    <ChevronRightIcon className="w-5 h-5 transition-transform group-hover:translate-x-1" />
                  </motion.span>
                  {isGenerating && (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="flex absolute inset-0 justify-center items-center"
                    >
                      <motion.div
                        animate={{ rotate: 360 }}
                        transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                        className="w-5 h-5 rounded-full border-2 border-white border-t-transparent"
                      />
                    </motion.div>
                  )}
                </motion.button>
                <button className="px-8 py-4 text-base font-semibold text-gray-900 bg-white rounded-full border border-gray-300 transition-all duration-300 hover:scale-105 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-white dark:hover:bg-gray-700">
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
              <div className="absolute inset-0 bg-gradient-to-r from-blue-500 to-purple-600 rounded-2xl opacity-20 blur-3xl animate-pulse"></div>
              <motion.div
                className="relative p-8 bg-white rounded-2xl border border-gray-200 shadow-2xl dark:border-gray-700 dark:bg-gray-800"
                whileHover={{ scale: 1.02 }}
                transition={{ duration: 0.3 }}
              >
                <div className="flex gap-2 items-center mb-4">
                  <div className="w-3 h-3 bg-red-500 rounded-full"></div>
                  <div className="w-3 h-3 bg-yellow-500 rounded-full"></div>
                  <div className="w-3 h-3 bg-green-500 rounded-full"></div>
                </div>
                <div className="space-y-3">
                  <div className="flex gap-3 items-start">
                    <span className="font-mono text-sm text-purple-600 dark:text-purple-400">
                      →
                    </span>
                    <p className="text-sm text-gray-700 dark:text-gray-300">
                      Build an e-commerce store with user authentication...
                    </p>
                  </div>
                  <div className="ml-6 space-y-2">
                    <div className="w-3/4 h-2 bg-gradient-to-r from-blue-500 to-purple-600 rounded-full animate-pulse"></div>
                    <div className="w-full h-2 bg-gray-200 rounded-full dark:bg-gray-700"></div>
                    <div className="w-5/6 h-2 bg-gray-200 rounded-full dark:bg-gray-700"></div>
                  </div>
                  <div className="flex gap-2 items-center pt-2 text-sm text-green-600 dark:text-green-400">
                    <CheckCircle2Icon className="w-4 h-4" />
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
        className="px-4 py-20 bg-white transition-colors duration-500 dark:bg-gray-800/50 sm:px-6 lg:px-8"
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
                className="p-6 bg-white rounded-xl border border-gray-200 cursor-pointer dark:border-gray-700 dark:bg-gray-800"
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
            className="p-8 mt-16 bg-gradient-to-r from-blue-50 to-purple-50 rounded-2xl border border-gray-200 dark:border-gray-700 dark:from-gray-800 dark:to-gray-900"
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
            className="flex flex-wrap gap-3 justify-center mb-12"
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
                className="cursor-pointer group"
                initial={{ y: 50, opacity: 0 }}
                whileInView={{ y: 0, opacity: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: idx * 0.1 }}
                whileHover={{ y: -10 }}
              >
                <div className="overflow-hidden relative bg-gray-200 rounded-xl aspect-video dark:bg-gray-800">
                  <img
                    src={board.image}
                    alt={board.title}
                    className="object-cover w-full h-full transition-transform duration-500 group-hover:scale-110"
                    onError={(e) => {
                      e.target.src = `https://placehold.co/400x300/E0E7FF/4338CA?text=Image+Error`;
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t to-transparent opacity-0 transition-opacity duration-300 from-black/60 group-hover:opacity-100">
                    <div className="absolute right-4 bottom-4 left-4">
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
        className="px-4 py-20 bg-white transition-colors duration-500 dark:bg-gray-800/50 sm:px-6 lg:px-8"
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

            <div className="flex relative justify-between">
              {steps.map((step, idx) => (
                <motion.div
                  key={idx}
                  className="flex flex-col items-center w-1/3"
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
                className="p-6 bg-white rounded-xl border border-gray-200 cursor-pointer dark:border-gray-700 dark:bg-gray-800"
                initial={{ y: 50, opacity: 0 }}
                whileInView={{ y: 0, opacity: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: idx * 0.1 }}
                whileHover={{ y: -10, scale: 1.02 }}
              >
                <p className="mb-6 text-gray-600 dark:text-gray-300">
                  "{testimonial.text}"
                </p>
                <div className="flex gap-4 items-center">
                  <img
                    src={testimonial.image}
                    alt={testimonial.name}
                    className="w-12 h-12 rounded-full"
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

      </main>

      <Footer />
    </motion.div>
  );
}