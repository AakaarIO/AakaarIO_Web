'use client';

import { setNavState, takeNavState } from '@/lib/navState';

/**
 * PromptEntry.jsx
 * ----------------------------------------
 * Page for entering AI prompts to generate content.
 * Handles prompt input and generation trigger.
 * 
 * Tech Stack:
 * - React
 * - Tailwind CSS
 * - next/navigation (App Router)
 * - lucide-react icons
 */

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion'; // Import AnimatePresence
 // Import useNavigate
import Header from '@/components/common/Header/Header';
import Footer from '@/components/common/Footer/Footer';
import BackendNicheSelector from '@/components/common/BackendNicheSelector';
import { useRouter } from 'next/navigation';
// --- Icon Components ---

const SparklesIcon = ({ className }) => (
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
    <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"></path>
    <path d="M5 3v4"></path>
    <path d="M19 17v4"></path>
    <path d="M3 5h4"></path>
    <path d="M17 19h4"></path>
  </svg>
);

const ArrowRightIcon = ({ className }) => (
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
    <path d="M5 12h14"></path>
    <path d="m12 5 7 7-7 7"></path>
  </svg>
);

const Wand2Icon = ({ className }) => (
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
    <path d="M15 4V2"></path>
    <path d="M15 16v-2"></path>
    <path d="M8 9h2"></path>
    <path d="M20 9h2"></path>
    <path d="M17.8 11.8 19 13"></path>
    <path d="M15 9h0"></path>
    <path d="M17.8 6.2 19 5"></path>
    <path d="m3 21 9-9"></path>
    <path d="M12.2 6.2 11 5"></path>
  </svg>
);

const LightbulbIcon = ({ className }) => (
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
    <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"></path>
    <path d="M9 18h6"></path>
    <path d="M10 22h4"></path>
  </svg>
);

const HomeIcon = ({ className }) => (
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
    <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
    <polyline points="9 22 9 12 15 12 15 22"></polyline>
  </svg>
);

const LayoutDashboardIcon = ({ className }) => (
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
    <rect width="7" height="9" x="3" y="3" rx="1"></rect>
    <rect width="7" height="5" x="14" y="3" rx="1"></rect>
    <rect width="7" height="9" x="14" y="12" rx="1"></rect>
    <rect width="7" height="5" x="3" y="16" rx="1"></rect>
  </svg>
);

const ShoppingBagIcon = ({ className }) => (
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
    <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"></path>
    <path d="M3 6h18"></path>
    <path d="M16 10a4 4 0 0 1-8 0"></path>
  </svg>
);

const CameraIcon = ({ className }) => (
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
    <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"></path>
    <circle cx="12" cy="13" r="3"></circle>
  </svg>
);

const FileTextIcon = ({ className }) => (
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
    <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"></path>
    <polyline points="14 2 14 8 20 8"></polyline>
    <line x1="16" x2="8" y1="13" y2="13"></line>
    <line x1="16" x2="8" y1="17" y2="17"></line>
    <line x1="10" x2="8" y1="9" y2="9"></line>
  </svg>
);

const BriefcaseIcon = ({ className }) => (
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
    <rect width="20" height="14" x="2" y="7" rx="2" ry="2"></rect>
    <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"></path>
  </svg>
);

const UtensilsIcon = ({ className }) => (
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
    <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"></path>
    <path d="M7 2v20"></path>
    <path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"></path>
  </svg>
);

const PlaneIcon = ({ className }) => (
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
    <path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"></path>
  </svg>
);

const HeartIcon = ({ className }) => (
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
    <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"></path>
  </svg>
);

const CheckIcon = ({ className }) => (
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
    <polyline points="20 6 9 17 4 12"></polyline>
  </svg>
);

// --- Data ---

const suggestions = [
  "A modern portfolio website with a hero section and project gallery",
  "An e-commerce landing page with product cards and testimonials",
  "A SaaS dashboard with charts and data tables",
  "A minimalist blog layout with card-based articles",
];

const templates = [
  {
    id: "saas",
    name: "SaaS Landing",
    icon: LayoutDashboardIcon,
    color: "from-blue-500 to-cyan-500",
    description: "Modern SaaS product page with features, pricing, and CTA sections",
    prompt: "A modern SaaS landing page with a bold hero section featuring a gradient background, feature grid with icons, pricing table with 3 tiers, testimonial carousel, and a call-to-action footer"
  },
  {
    id: "ecommerce",
    name: "E-Commerce",
    icon: ShoppingBagIcon,
    color: "from-blue-400 to-cyan-400",
    description: "Product showcase with cart, filters, and checkout flow",
    prompt: "An e-commerce product page with a hero banner, product grid with hover effects, category filters, featured products section, customer reviews, and newsletter signup"
  },
  {
    id: "portfolio",
    name: "Portfolio",
    icon: CameraIcon,
    color: "from-amber-500 to-orange-500",
    description: "Creative portfolio with project gallery and about section",
    prompt: "A creative portfolio website with an animated hero section, project gallery with masonry layout, skills showcase, about me section with timeline, and contact form"
  },
  {
    id: "blog",
    name: "Blog",
    icon: FileTextIcon,
    color: "from-green-500 to-emerald-500",
    description: "Clean blog layout with featured posts and categories",
    prompt: "A minimalist blog homepage with a featured post hero, article cards in a grid layout, category sidebar, author bio section, and newsletter subscription"
  },
  {
    id: "agency",
    name: "Agency",
    icon: BriefcaseIcon,
    color: "from-blue-600 to-cyan-600",
    description: "Professional agency site with services and team showcase",
    prompt: "A professional agency website with a video hero background, services grid with icons, team member cards, client logos carousel, case studies section, and contact form"
  },
  {
    id: "restaurant",
    name: "Restaurant",
    icon: UtensilsIcon,
    color: "from-blue-500 to-cyan-500",
    description: "Restaurant site with menu, gallery, and reservations",
    prompt: "An elegant restaurant website with a fullscreen hero image, menu sections with categories, photo gallery, chef spotlight, customer reviews, and online reservation form"
  },
  {
    id: "travel",
    name: "Travel",
    icon: PlaneIcon,
    color: "from-cyan-500 to-blue-500",
    description: "Travel booking with destinations and itineraries",
    prompt: "A travel booking website with a search hero section, popular destinations grid, travel packages with pricing, customer testimonials, travel tips blog, and booking form"
  },
  {
    id: "health",
    name: "Health & Wellness",
    icon: HeartIcon,
    color: "from-blue-400 to-cyan-400",
    description: "Wellness site with services and appointment booking",
    prompt: "A health and wellness website with a calming hero section, services grid, practitioner profiles, client testimonials, wellness blog, and appointment scheduling"
  },
];

// --- Main Component ---

export default function PromptEntry() {
  const [prompt, setPrompt] = useState("");

  // Prefill from the landing-page hero's "Start with AI" handoff, if any.
  // Read-once: takeNavState clears it so a refresh doesn't keep re-filling
  // over whatever the user has since typed here.
  useEffect(() => {
    const stashed = takeNavState('heroPrompt');
    if (stashed && stashed.prompt) setPrompt(stashed.prompt);
  }, []);

  const [selectedTemplate, setSelectedTemplate] = useState(null);
  const [activeTab, setActiveTab] = useState("prompt");
  const [darkMode, setDarkMode] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();
  const [mode, setMode] = useState('frontend'); // 'frontend' or 'backend'
  const [backendNiche, setBackendNiche] = useState('REST CRUD API');
const [backendFiles, setBackendFiles] = useState([]);
const handleSubmit = async (e) => {
  e.preventDefault();
  if (!prompt.trim()) return;

  setIsLoading(true);
  setError('');

  try {
    const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000';

    if (mode === 'backend') {
      // Backend generator flow
      const response = await fetch(
        `${baseUrl}${process.env.NEXT_PUBLIC_API_BACKEND_GENERATE}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${localStorage.getItem('authToken')}`,
          },
          body: JSON.stringify({
            description: prompt,
            niche: backendNiche
          })
        }
      );

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Backend generation failed');
      }

      const data = await response.json();
      setNavState('editor', {
          mode: 'backend',
          files: data.files,
          prompt: prompt,
          niche: backendNiche
        });
      router.push('/editor');

   } else if (mode === 'fullstack') {
  // Full Stack — calls both APIs via unified endpoint
  const response = await fetch(
    `${baseUrl}${process.env.NEXT_PUBLIC_API_GENERATE_FULL}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        description: prompt,
        niche: selectedTemplate || 'SaaS Dashboard',
        backend_niche: backendNiche
      })
    }
  );

  if (!response.ok) {
    const data = await response.json();
    throw new Error(data.error || 'Full stack generation failed');
  }

  const data = await response.json();
  setNavState('editor', {
      mode: 'fullstack',
      elements: data.elements,
      files: data.files,
      prompt: prompt,
      metadata: data.metadata
    });
      router.push('/editor');

} else {
      // Existing frontend flow — keep exactly as is
      const response = await fetch(
        `${baseUrl}${process.env.NEXT_PUBLIC_API_PROMPT_ENTRY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: prompt,
            template: selectedTemplate
          })
        }
      );

      if (!response.ok) {
        router.push('/login');
        return;
      }

      const data = await response.json();
      setNavState('editor', {
          prompt: prompt,
          generatedElements: data.elements
        });
      router.push('/editor');
    }

  } catch (err) {
    setError(err.message || 'Something went wrong');
  } finally {
    setIsLoading(false);
  }
};

  const handleTemplateSelect = (template) => {
    setSelectedTemplate(template.id);
    setPrompt(template.prompt);
  };

  const handleKeyDown = (e) => {
    // Allow Ctrl+Enter or Cmd+Enter to submit, Shift+Enter for new line
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      transition={{ duration: 0.5 }}
      className="min-h-screen font-sans antialiased text-gray-900 transition-colors duration-500 bg-gray-50 dark:bg-gray-900 dark:text-white"
    >
      
      <Header darkMode={darkMode} setDarkMode={setDarkMode} showNav={false} />

      <main className="flex-grow">
        {/* ==============================================================
            BACKGROUND EFFECTS
            - Animated gradient blobs for visual interest
            - Creates depth and modern aesthetic
        ============================================================== */}
        
        <div className="absolute inset-0 overflow-hidden">
          <motion.div
            animate={{ 
              x: [0, 80, 0],
              y: [0, -50, 0],
              scale: [1, 1.2, 1]
            }}
            transition={{ duration: 12, repeat: Infinity, ease: "easeInOut" }}
            className="absolute top-1/4 left-1/4 w-[500px] h-[500px] rounded-full bg-gradient-to-br from-blue-500/20 to-cyan-500/10 blur-3xl"
          />
          <motion.div
            animate={{ 
              x: [0, -60, 0],
              y: [0, 60, 0],
              scale: [1.2, 1, 1.2]
            }}
            transition={{ duration: 15, repeat: Infinity, ease: "easeInOut" }}
            className="absolute bottom-1/4 right-1/4 w-[400px] h-[400px] rounded-full bg-gradient-to-tr from-cyan-500/20 to-blue-500/10 blur-3xl"
          />
        </div>

        {/* ==============================================================
            MAIN CONTENT
            - Prompt input or template selection
            - AI-powered creation interface
        ============================================================== */}

        <div className="relative z-10 flex flex-col items-center px-6 py-8">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
            className="w-full max-w-4xl"
          >
          
          {/* ----------------------------------------------------------
              Title Section
          ---------------------------------------------------------- */}
          
          <div className="mb-8 text-center">
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.2 }}
              className="inline-flex items-center gap-2 px-4 py-2 mb-6 bg-blue-100 rounded-full dark:bg-blue-900/30"
            >
              <Wand2Icon className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span className="text-sm font-medium text-blue-600 dark:text-blue-400">
                AI-Powered Design
              </span>
            </motion.div>
            
            <motion.h1
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 }}
              className="mb-4 text-4xl font-bold text-gray-900 md:text-5xl dark:text-white"
            >
              What would you like to{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-cyan-600">
                create
              </span>
              ?
            </motion.h1>

            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.4 }}
              className="text-lg text-gray-600 dark:text-gray-300"
            >
              Describe your idea or choose a template to get started
            </motion.p>
          </div>
{/* ----------------------------------------------------------
    Mode Switcher (Frontend UI vs Backend Code)
---------------------------------------------------------- */}
<motion.div
  initial={{ opacity: 0, y: 10 }}
  animate={{ opacity: 1, y: 0 }}
  transition={{ delay: 0.4 }}
  className="flex justify-center mb-4"
>
<div className="inline-flex p-1 border border-gray-200 rounded-xl backdrop-blur-md bg-white/50 dark:bg-gray-800/50 dark:border-gray-700">
  <button
    onClick={() => setMode('frontend')}
    className={`px-6 py-2.5 rounded-lg text-sm font-medium transition-all ${
      mode === 'frontend'
        ? 'bg-gradient-to-r from-blue-600 to-cyan-600 text-white shadow-lg'
        : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
    }`}
  >
    🎨 Frontend UI
  </button>
  <button
    onClick={() => setMode('backend')}
    className={`px-6 py-2.5 rounded-lg text-sm font-medium transition-all ${
      mode === 'backend'
        ? 'bg-gradient-to-r from-blue-600 to-cyan-600 text-white shadow-lg'
        : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
    }`}
  >
    ⚙️ Backend Code
  </button>
  <button
    onClick={() => setMode('fullstack')}
    className={`px-6 py-2.5 rounded-lg text-sm font-medium transition-all ${
      mode === 'fullstack'
        ? 'bg-gradient-to-r from-purple-600 to-blue-600 text-white shadow-lg'
        : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
    }`}
  >
   Full Stack
  </button>
</div>
</motion.div>
          {/* ----------------------------------------------------------
              Tab Switcher (Prompt vs Templates)
          ---------------------------------------------------------- */}
          
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.45 }}
            className="flex justify-center mb-6"
          >
            <div className="inline-flex p-1 border border-gray-200 rounded-xl backdrop-blur-md bg-white/50 dark:bg-gray-800/50 dark:border-gray-700">
              <button
                onClick={() => setActiveTab("prompt")}
                className={`px-6 py-2.5 rounded-lg text-sm font-medium transition-all ${
                  activeTab === "prompt"
                    ? "bg-gradient-to-r from-blue-600 to-cyan-600 text-white shadow-lg"
                    : "text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white"
                }`}
              >
                <Wand2Icon className="inline-block w-4 h-4 mr-2" />
                Describe Your Idea
              </button>
              <button
                onClick={() => setActiveTab("templates")}
                className={`px-6 py-2.5 rounded-lg text-sm font-medium transition-all ${
                  activeTab === "templates"
                    ? "bg-gradient-to-r from-blue-600 to-cyan-600 text-white shadow-lg"
                    : "text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white"
                }`}
              >
                <LayoutDashboardIcon className="inline-block w-4 h-4 mr-2" />
                Choose Template
              </button>
            </div>
          </motion.div>

          {/* ----------------------------------------------------------
              Content Area (Prompt Input or Template Gallery)
          ---------------------------------------------------------- */}
          
          <AnimatePresence mode="wait">
            {activeTab === "prompt" ? (
              
              /* ======================================================
                  PROMPT TAB
                  - Text input for describing the project
                  - Quick suggestions for inspiration
              ====================================================== */
              
              <motion.div
                key="prompt"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                transition={{ duration: 0.3 }}
              >
                {/* Backend Niche Selector — only shows in backend mode */}
{(mode === 'backend' || mode === 'fullstack') && (
  <div className="max-w-2xl mx-auto mb-4">
    <BackendNicheSelector
      value={backendNiche}
      onChange={setBackendNiche}
    />
  </div>
)}
                {/* Prompt Input */}
                <div className="relative max-w-2xl mx-auto">
                  <div className="p-2 border border-gray-200 shadow-lg rounded-2xl backdrop-blur-md bg-white/50 dark:bg-gray-800/50 dark:border-gray-700">
                    <div className="flex flex-col gap-4 p-4">
                      {error && (
                        <div className="px-4 py-2 text-sm font-medium text-red-500 border rounded-lg bg-red-500/10 border-red-500/20">
                          {error}
                        </div>
                      )}
                      <textarea
                        value={prompt}
                        onChange={(e) => {
                          setPrompt(e.target.value);
                          setSelectedTemplate(null);
                        }}
                        onKeyDown={handleKeyDown}
                        placeholder="e.g., A modern landing page for a fitness app with a hero section, feature cards, and a pricing table..."
                        className="w-full min-h-[140px] bg-transparent border-0 resize-none text-base placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:outline-none focus:ring-0 text-gray-900 dark:text-white"
                        aria-label="Describe your design idea"
                        disabled={isLoading}
                      />
                    </div>
                    <div className="flex items-center justify-between px-4 pb-4">
                      <span className="text-xs text-gray-500 dark:text-gray-400">
                        Ctrl+Enter to continue (Shift+Enter for new line)
                      </span>
                      <button 
                        onClick={handleSubmit}
                        disabled={!prompt.trim() || isLoading}
                        className="flex items-center gap-2 rounded-full bg-gradient-to-r from-blue-600 to-cyan-600 px-6 py-2.5 text-sm font-semibold text-white transition-all duration-300 hover:scale-105 hover:shadow-xl disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100 group min-w-[140px] justify-center"
                      >
                        {isLoading ? (
                          <div className="w-5 h-5 border-2 rounded-full animate-spin border-white/30 border-t-white" />
                        ) : (
                          <>
                            <SparklesIcon className="w-4 h-4" />
                            {mode === 'backend' ? 'Generate Backend' : mode === 'fullstack' ? 'Generate Full Stack' : 'Create Design'}
                            <ArrowRightIcon className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Suggestions */}
                <div className="max-w-2xl mx-auto mt-8">
                  <div className="flex items-center gap-2 mb-4 text-gray-600 dark:text-gray-400">
                    <LightbulbIcon className="w-4 h-4" />
                    <span className="text-sm">Try one of these ideas</span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {suggestions.map((suggestion, index) => (
                      <motion.button
                        key={index}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.1 + index * 0.05 }}
                        onClick={() => setPrompt(suggestion)}
                        className="p-4 text-sm text-left text-gray-600 transition-all border border-gray-200 rounded-xl backdrop-blur-md bg-white/50 dark:bg-gray-800/50 dark:border-gray-700 hover:border-blue-500 dark:hover:border-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                      >
                        {suggestion}
                      </motion.button>
                    ))}
                  </div>
                </div>
              </motion.div>
            ) : (
              
              /* ======================================================
                  TEMPLATES TAB
                  - Pre-built template gallery
                  - Template preview and selection
              ====================================================== */
              
              <motion.div
                key="templates"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                transition={{ duration: 0.3 }}
              >
                
                {/* Template Gallery */}
                <div className="grid grid-cols-1 gap-4 mb-6 sm:grid-cols-2 lg:grid-cols-4">
                  {templates.map((template, index) => (
                    <motion.button
                      key={template.id}
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.05 * index }}
                      onClick={() => handleTemplateSelect(template)}
                      className={`relative group text-left p-5 rounded-2xl bg-white/50 backdrop-blur-md dark:bg-gray-800/50 border transition-all duration-300 ${
                        selectedTemplate === template.id
                          ? "border-blue-500 bg-blue-50 dark:bg-blue-900/20 scale-[1.02]"
                          : "border-gray-200 dark:border-gray-700 hover:border-blue-500 dark:hover:border-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/10"
                      }`}
                    >
                      {selectedTemplate === template.id && (
                        <motion.div
                          initial={{ scale: 0 }}
                          animate={{ scale: 1 }}
                          className="absolute flex items-center justify-center w-6 h-6 bg-blue-600 rounded-full top-3 right-3"
                        >
                          <CheckIcon className="w-4 h-4 text-white" />
                        </motion.div>
                      )}
                      <div className={`w-12 h-12 rounded-xl bg-gradient-to-br ${template.color} flex items-center justify-center mb-4 group-hover:scale-110 transition-transform`}>
                        <template.icon className="w-6 h-6 text-white" />
                      </div>
                      <h3 className="mb-1 font-semibold text-gray-900 dark:text-white">
                        {template.name}
                      </h3>
                      <p className="text-xs text-gray-600 dark:text-gray-400 line-clamp-2">
                        {template.description}
                      </p>
                    </motion.button>
                  ))}
                </div>

                {/* Selected Template Preview */}
                <AnimatePresence>
                  {selectedTemplate && (
                    <motion.div
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 10 }}
                      className="max-w-2xl p-6 mx-auto border rounded-2xl backdrop-blur-md bg-white/50 dark:bg-gray-800/50 border-blue-500/50 dark:border-blue-500/30"
                    >
                      <div className="flex items-start justify-between gap-4 mb-4">
                        <div>
                          <h3 className="mb-1 text-lg font-semibold text-gray-900 dark:text-white">
                            {templates.find(t => t.id === selectedTemplate)?.name} Template
                          </h3>
                          <p className="text-sm text-gray-600 dark:text-gray-400">
                            {templates.find(t => t.id === selectedTemplate)?.description}
                          </p>
                        </div>
                      </div>
                      <div className="p-4 mb-4 bg-gray-100 rounded-xl dark:bg-gray-900/50">
                        <p className="text-sm italic text-gray-700 dark:text-gray-300">"{prompt}"</p>
                      </div>
                      <div className="flex justify-end">
                        <motion.button 
                          onClick={handleSubmit}
                          className="flex items-center gap-2 rounded-full bg-gradient-to-r from-blue-600 to-cyan-500 px-6 py-2.5 text-sm font-semibold text-white transition-all duration-300 hover:scale-105 hover:shadow-xl group"
                        >
                          <SparklesIcon className="w-4 h-4" />
                          Use This Template
                          <ArrowRightIcon className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                        </motion.button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {!selectedTemplate && (
                  <motion.p
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="mt-4 text-sm text-center text-gray-600 dark:text-gray-400"
                  >
                    Select a template to preview and customize
                  </motion.p>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </div>
      </main>
      <Footer />
    </motion.div>
  );
}