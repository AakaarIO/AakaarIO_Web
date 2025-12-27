/**
 * Header.jsx
 * ----------------------------------------
 * Shared navigation header for IntelliCanva.
 * Includes logo, desktop navigation, and mobile menu.
 */

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion'; // Import AnimatePresence
import { useNavigate, useLocation, Link } from 'react-router-dom'; // Import useNavigate
import { Sparkles, Menu, X, ChevronDown } from 'lucide-react'; // Import icons
import Button from '../../ui/Button/Button.jsx';
import { cn } from '../../../utils/utils'; // Import cn utility function

// --- Main Header Component ---

const FloatingHeader = () => {
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toolsDropdownOpen, setToolsDropdownOpen] = useState(false);
  const [templatesDropdownOpen, setTemplatesDropdownOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const isActive = (path) => location.pathname === path;

  // Handle scroll effect
  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 20);
    };

    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <>
      {/* ==============================================================
          FLOATING HEADER
          - Sticky positioning with floating effect
          - Glassmorphism background
          - Animated on scroll
          - Responsive design
      ============================================================== */}

      <motion.header
        initial={{ y: -100, opacity: 10 }}
        animate={{ y: 0, opacity: 2 }}
        transition={{ duration: 0.6 }}
        className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[95%] max-w-7xl"
      >
        <motion.div
          animate={{
            backdropFilter: scrolled ? 'blur(8px)' : 'blur(10px)',
          }}
          className={`rounded-4xl border transition-all duration-300  ${
            scrolled
              ? 'shadow-2xl bg-blue-500/20 border-blue-500/20'
              : 'shadow-lg bg-gray-900/80 border-gray-600/30'
          }`}
        >
          <div className="flex justify-between items-center px-10 py-5">
            
            {/* ----------------------------------------------------------
                Brand Logo & Name
            ---------------------------------------------------------- */}
            
            <Link to="/" className="flex gap-3 items-center group">
              <div className="flex justify-center items-center w-12 h-12 bg-gradient-to-br from-cyan-400 to-blue-500 rounded-2xl shadow-lg transition-transform group-hover:scale-110">
                <Sparkles className="w-7 h-7 text-white" />
              </div>
              <span className="text-2xl font-bold">
                <span className="text-white">Intelli</span>
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-blue-500">
                  Canva
                </span>
              </span>
            </Link>

            {/* ----------------------------------------------------------
                Desktop Navigation
            ---------------------------------------------------------- */}
            
            <nav className="hidden gap-3 items-center lg:flex">
              <motion.div
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
              >
                <Link
                  to="/features"
                  className={cn(
                    "nav-item-glow flex items-center gap-2 px-4 py-2.5 text-base text-white/80 hover:text-white transition-all duration-300 rounded-full hover:bg-white/10 relative overflow-hidden group",
                    isActive('/features')
                      ? 'text-white bg-white/15'
                      : ''
                  )}
                >
                  <span className="absolute inset-0 bg-gradient-to-r opacity-0 transition-opacity duration-500 from-cyan-400/0 via-cyan-400/20 to-cyan-400/0 group-hover:opacity-100" />
                  <span className="relative">Features</span>
                </Link>
              </motion.div>

              {/* Tools Dropdown */}
              <div className="relative">
                <motion.button
                  onClick={() => {
                    setToolsDropdownOpen(!toolsDropdownOpen);
                    setTemplatesDropdownOpen(false);
                  }}
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  className={cn(
                    "nav-item-glow flex items-center gap-1 px-4 py-2.5 text-base text-white/80 hover:text-white transition-all duration-300 rounded-full hover:bg-white/10 relative overflow-hidden group",
                    toolsDropdownOpen
                      ? 'text-white bg-white/15'
                      : ''
                  )}
                >
                  <span className="absolute inset-0 bg-gradient-to-r opacity-0 transition-opacity duration-500 from-cyan-400/0 via-cyan-400/20 to-cyan-400/0 group-hover:opacity-100" />
                  <span className="flex relative gap-2 items-center">
                    Tools
                    <motion.div
                      animate={{ rotate: toolsDropdownOpen ? 180 : 0 }}
                      transition={{ duration: 0.2 }}
                    >
                      <ChevronDown className="w-4 h-4" />
                    </motion.div>
                  </span>
                </motion.button>
                
                <AnimatePresence>
                  {toolsDropdownOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 10 }}
                      className="overflow-hidden absolute left-0 top-full mt-3 w-56 rounded-xl border shadow-2xl backdrop-blur-xl bg-gray-900/95 border-gray-700/50"
                    >
                      <div className="py-3">
                        <motion.button
                          onClick={() => {
                            navigate('/editor');
                            setToolsDropdownOpen(false);
                          }}
                          whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                          className="px-5 py-3 w-full text-base text-left text-gray-300 transition-all"
                        >
                          AI Editor
                        </motion.button>
                        <motion.button
                          onClick={() => {
                            navigate('/generator');
                            setToolsDropdownOpen(false);
                          }}
                          whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                          className="px-5 py-3 w-full text-base text-left text-gray-300 transition-all"
                        >
                          Code Generator
                        </motion.button>
                        <motion.button
                          onClick={() => {
                            navigate('/designer');
                            setToolsDropdownOpen(false);
                          }}
                          whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                          className="px-5 py-3 w-full text-base text-left text-gray-300 transition-all"
                        >
                          Design System
                        </motion.button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Templates Dropdown */}
              <div className="relative">
                <motion.button
                  onClick={() => {
                    setTemplatesDropdownOpen(!templatesDropdownOpen);
                    setToolsDropdownOpen(false);
                  }}
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  className={cn(
                    "nav-item-glow flex items-center gap-1 px-4 py-2.5 text-base text-white/80 hover:text-white transition-all duration-300 rounded-full hover:bg-white/10 relative overflow-hidden group",
                    templatesDropdownOpen
                      ? 'text-white bg-white/15'
                      : ''
                  )}
                >
                  <span className="absolute inset-0 bg-gradient-to-r opacity-0 transition-opacity duration-500 from-cyan-400/0 via-cyan-400/20 to-cyan-400/0 group-hover:opacity-100" />
                  <span className="flex relative gap-2 items-center">
                    Templates
                    <motion.div
                      animate={{ rotate: templatesDropdownOpen ? 180 : 0 }}
                      transition={{ duration: 0.2 }}
                    >
                      <ChevronDown className="w-4 h-4" />
                    </motion.div>
                  </span>
                </motion.button>
                
                <AnimatePresence>
                  {templatesDropdownOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 10 }}
                      className="overflow-hidden absolute left-0 top-full mt-3 w-56 rounded-xl border shadow-2xl backdrop-blur-xl bg-gray-900/95 border-gray-700/50"
                    >
                      <div className="py-3">
                        <motion.button
                          onClick={() => {
                            navigate('/templates/saas');
                            setTemplatesDropdownOpen(false);
                          }}
                          whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                          className="px-5 py-3 w-full text-base text-left text-gray-300 transition-all"
                        >
                          SaaS Templates
                        </motion.button>
                        <motion.button
                          onClick={() => {
                            navigate('/templates/ecommerce');
                            setTemplatesDropdownOpen(false);
                          }}
                          whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                          className="px-5 py-3 w-full text-base text-left text-gray-300 transition-all"
                        >
                          E-commerce
                        </motion.button>
                        <motion.button
                          onClick={() => {
                            navigate('/templates/portfolio');
                            setTemplatesDropdownOpen(false);
                          }}
                          whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                          className="px-5 py-3 w-full text-base text-left text-gray-300 transition-all"
                        >
                          Portfolio
                        </motion.button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <motion.div
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
              >
                <Link
                  to="/pricing"
                  className={cn(
                    "nav-item-glow flex items-center gap-2 px-4 py-2.5 text-base text-white/80 hover:text-white transition-all duration-300 rounded-full hover:bg-white/10 relative overflow-hidden group",
                    isActive('/pricing')
                      ? 'text-white bg-white/15'
                      : ''
                  )}
                >
                  <span className="absolute inset-0 bg-gradient-to-r opacity-0 transition-opacity duration-500 from-cyan-400/0 via-cyan-400/20 to-cyan-400/0 group-hover:opacity-100" />
                  <span className="relative">Pricing</span>
                </Link>
              </motion.div>

              <motion.div
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
              >
                <Link
                  to="/gallery"
                  className={cn(
                    "nav-item-glow flex items-center gap-2 px-4 py-2.5 text-base text-white/80 hover:text-white transition-all duration-300 rounded-full hover:bg-white/10 relative overflow-hidden group",
                    isActive('/gallery')
                      ? 'text-white bg-white/15'
                      : ''
                  )}
                >
                  <span className="absolute inset-0 bg-gradient-to-r opacity-0 transition-opacity duration-500 from-cyan-400/0 via-cyan-400/20 to-cyan-400/0 group-hover:opacity-100" />
                  <span className="relative">Gallery</span>
                </Link>
              </motion.div>
            </nav>

            {/* ----------------------------------------------------------
                Action Buttons
            ---------------------------------------------------------- */}
            
            <div className="hidden gap-4 items-center lg:flex">
              <motion.div
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
              >
                <Button
                  onClick={() => navigate('/login')}
                  variant="glass"
                  size="default"
                  className="px-7 py-3 text-base font-semibold rounded-2xl"
                >
                  Sign In
                </Button>
              </motion.div>
              <motion.div
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
              >
                <Button
                  onClick={() => navigate('/prompt-entry')}
                  variant="hero"
                  size="default"
                  className="px-7 py-3 text-base font-semibold rounded-2xl"
                >
                  Get Started
                </Button>
              </motion.div>
            </div>

            {/* ----------------------------------------------------------
                Mobile Menu Button
            ---------------------------------------------------------- */}
            
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden p-2.5 rounded-lg text-gray-300 hover:text-white hover:bg-white/5 transition-all"
            >
              {mobileMenuOpen ? (
                <X className="w-7 h-7" />
              ) : (
                <Menu className="w-7 h-7" />
              )}
            </button>
          </div>

          {/* ----------------------------------------------------------
              Mobile Menu
          ---------------------------------------------------------- */}
          
          <AnimatePresence>
            {mobileMenuOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden border-t lg:hidden border-gray-700/50"
              >
                <nav className="px-6 py-5 space-y-3">
                  <motion.div whileHover={{ x: 4 }} whileTap={{ scale: 0.98 }}>
                    <Button
                      onClick={() => {
                        navigate("/");
                        setMobileMenuOpen(false);
                      }}
                      variant={isActive("/") ? "ghost" : "ghost"}
                      className={cn(
                        "justify-start py-3 w-full text-base transition-colors",
                        isActive("/")
                          ? "font-medium text-white bg-white/10"
                          : "text-gray-300 hover:text-white hover:bg-white/5"
                      )}
                    >
                      Home
                    </Button>
                  </motion.div>
                  <motion.div whileHover={{ x: 4 }} whileTap={{ scale: 0.98 }}>
                    <Button
                      onClick={() => {
                        navigate("/features");
                        setMobileMenuOpen(false);
                      }}
                      variant={isActive("/features") ? "ghost" : "ghost"}
                      className={cn(
                        "justify-start py-3 w-full text-base transition-colors",
                        isActive("/features")
                          ? "font-medium text-white bg-white/10"
                          : "text-gray-300 hover:text-white hover:bg-white/5"
                      )}
                    >
                      Features
                    </Button>
                  </motion.div>
                  <motion.div whileHover={{ x: 4 }} whileTap={{ scale: 0.98 }}>
                    <Button
                      onClick={() => {
                        navigate("/editor");
                        setMobileMenuOpen(false);
                      }}
                      variant={isActive("/editor") ? "ghost" : "ghost"}
                      className={cn(
                        "justify-start py-3 w-full text-base transition-colors",
                        isActive("/editor")
                          ? "font-medium text-white bg-white/10"
                          : "text-gray-300 hover:text-white hover:bg-white/5"
                      )}
                    >
                      Tools
                    </Button>
                  </motion.div>
                  <motion.div whileHover={{ x: 4 }} whileTap={{ scale: 0.98 }}>
                    <Button
                      onClick={() => {
                        navigate("/templates");
                        setMobileMenuOpen(false);
                      }}
                      variant={isActive("/templates") ? "ghost" : "ghost"}
                      className={cn(
                        "justify-start py-3 w-full text-base transition-colors",
                        isActive("/templates")
                          ? "font-medium text-white bg-white/10"
                          : "text-gray-300 hover:text-white hover:bg-white/5"
                      )}
                    >
                      Templates
                    </Button>
                  </motion.div>
                  <motion.div whileHover={{ x: 4 }} whileTap={{ scale: 0.98 }}>
                    <Button
                      onClick={() => {
                        navigate("/pricing");
                        setMobileMenuOpen(false);
                      }}
                      variant={isActive("/pricing") ? "ghost" : "ghost"}
                      className={cn(
                        "justify-start py-3 w-full text-base transition-colors",
                        isActive("/pricing")
                          ? "font-medium text-white bg-white/10"
                          : "text-gray-300 hover:text-white hover:bg-white/5"
                      )}
                    >
                      Pricing
                    </Button>
                  </motion.div>
                  <motion.div whileHover={{ x: 4 }} whileTap={{ scale: 0.98 }}>
                    <Button
                      onClick={() => {
                        navigate("/gallery");
                        setMobileMenuOpen(false);
                      }}
                      variant={isActive("/gallery") ? "ghost" : "ghost"}
                      className={cn(
                        "justify-start py-3 w-full text-base transition-colors",
                        isActive("/gallery")
                          ? "font-medium text-white bg-white/10"
                          : "text-gray-300 hover:text-white hover:bg-white/5"
                      )}
                    >
                      Gallery
                    </Button>
                  </motion.div>
                  <div className="pt-5 space-y-3 border-t border-gray-700/50">
                    <motion.div
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                    >
                      <Button
                        onClick={() => {
                          navigate('/login');
                          setMobileMenuOpen(false);
                        }}
                        variant="glass"
                        size="default"
                        className="w-full px-5 py-3.5 rounded-2xl font-semibold text-base"
                      >
                        Sign In
                      </Button>
                    </motion.div>
                    <motion.div
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                    >
                      <Button
                        onClick={() => {
                          navigate('/prompt-entry');
                          setMobileMenuOpen(false);
                        }}
                        variant="hero"
                        size="default"
                        className="w-full px-5 py-3.5 rounded-2xl font-semibold text-base"
                      >
                        Get Started
                      </Button>
                    </motion.div>
                  </div>
                </nav>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </motion.header>

      {/* Spacer to prevent content from going under header */}
      <div className="h-20"></div>
    </>
  );
};

export default FloatingHeader;
