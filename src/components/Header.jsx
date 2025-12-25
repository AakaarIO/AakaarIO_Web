import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Sparkles, Menu, X, LogOut, User, ChevronDown } from 'lucide-react';
import Button from '@/components/ui/button.jsx';
import { cn } from '@/lib/utils';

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
        initial={{ y: -100, opacity: 0 }}
        animate={{ y: 0, opacity: 2 }}
        transition={{ duration: 0.6 }}
        className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[95%] max-w-7xl"
      >
        <motion.div
          animate={{
            backdropFilter: scrolled ? 'blur(30px)' : 'blur(20px)',
          }}
          className={`rounded-3xl border transition-all duration-300 ${
            scrolled
              ? 'bg-gray-900/80 border-gray-600/40 shadow-2xl'
              : 'bg-gray-900/60 border-gray-600/30 shadow-lg'
          }`}
        >
          <div className="px-10 py-5 flex items-center justify-between">
            
            {/* ----------------------------------------------------------
                Brand Logo & Name
            ---------------------------------------------------------- */}
            
            <Link to="/" className="flex items-center gap-3 group">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-cyan-400 to-blue-500 flex items-center justify-center transition-transform group-hover:scale-110 shadow-lg">
                <Sparkles className="w-7 h-7 text-white" />
              </div>
              <span className="text-2xl font-bold">
                <span className="text-white">Intelli</span>
                <span className="bg-gradient-to-r from-cyan-400 to-blue-500 bg-clip-text text-transparent">
                  Canva
                </span>
              </span>
            </Link>

            {/* ----------------------------------------------------------
                Desktop Navigation
            ---------------------------------------------------------- */}
            
            <nav className="hidden lg:flex items-center gap-3">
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
                  <span className="absolute inset-0 bg-gradient-to-r from-cyan-400/0 via-cyan-400/20 to-cyan-400/0 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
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
                  <span className="absolute inset-0 bg-gradient-to-r from-cyan-400/0 via-cyan-400/20 to-cyan-400/0 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                  <span className="relative flex items-center gap-2">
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
                      className="absolute top-full mt-3 left-0 w-56 rounded-xl bg-gray-900/95 backdrop-blur-xl border border-gray-700/50 shadow-2xl overflow-hidden"
                    >
                      <div className="py-3">
                        <motion.button
                          onClick={() => {
                            navigate('/editor');
                            setToolsDropdownOpen(false);
                          }}
                          whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                          className="w-full px-5 py-3 text-left text-base text-gray-300 transition-all"
                        >
                          AI Editor
                        </motion.button>
                        <motion.button
                          onClick={() => {
                            navigate('/generator');
                            setToolsDropdownOpen(false);
                          }}
                          whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                          className="w-full px-5 py-3 text-left text-base text-gray-300 transition-all"
                        >
                          Code Generator
                        </motion.button>
                        <motion.button
                          onClick={() => {
                            navigate('/designer');
                            setToolsDropdownOpen(false);
                          }}
                          whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                          className="w-full px-5 py-3 text-left text-base text-gray-300 transition-all"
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
                  <span className="absolute inset-0 bg-gradient-to-r from-cyan-400/0 via-cyan-400/20 to-cyan-400/0 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                  <span className="relative flex items-center gap-2">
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
                      className="absolute top-full mt-3 left-0 w-56 rounded-xl bg-gray-900/95 backdrop-blur-xl border border-gray-700/50 shadow-2xl overflow-hidden"
                    >
                      <div className="py-3">
                        <motion.button
                          onClick={() => {
                            navigate('/templates/saas');
                            setTemplatesDropdownOpen(false);
                          }}
                          whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                          className="w-full px-5 py-3 text-left text-base text-gray-300 transition-all"
                        >
                          SaaS Templates
                        </motion.button>
                        <motion.button
                          onClick={() => {
                            navigate('/templates/ecommerce');
                            setTemplatesDropdownOpen(false);
                          }}
                          whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                          className="w-full px-5 py-3 text-left text-base text-gray-300 transition-all"
                        >
                          E-commerce
                        </motion.button>
                        <motion.button
                          onClick={() => {
                            navigate('/templates/portfolio');
                            setTemplatesDropdownOpen(false);
                          }}
                          whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                          className="w-full px-5 py-3 text-left text-base text-gray-300 transition-all"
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
                  <span className="absolute inset-0 bg-gradient-to-r from-cyan-400/0 via-cyan-400/20 to-cyan-400/0 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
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
                  <span className="absolute inset-0 bg-gradient-to-r from-cyan-400/0 via-cyan-400/20 to-cyan-400/0 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                  <span className="relative">Gallery</span>
                </Link>
              </motion.div>
            </nav>

            {/* ----------------------------------------------------------
                Action Buttons
            ---------------------------------------------------------- */}
            
            <div className="hidden lg:flex items-center gap-4">
              <motion.div
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
              >
                <Button
                  onClick={() => navigate('/login')}
                  variant="glass"
                  size="default"
                  className="px-7 py-3 rounded-2xl font-semibold text-base"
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
                  className="px-7 py-3 rounded-2xl font-semibold text-base"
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
                className="lg:hidden border-t border-gray-700/50 overflow-hidden"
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
                        "w-full justify-start text-base transition-colors py-3",
                        isActive("/")
                          ? "text-white font-medium bg-white/10"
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
                        "w-full justify-start text-base transition-colors py-3",
                        isActive("/features")
                          ? "text-white font-medium bg-white/10"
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
                        "w-full justify-start text-base transition-colors py-3",
                        isActive("/editor")
                          ? "text-white font-medium bg-white/10"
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
                        "w-full justify-start text-base transition-colors py-3",
                        isActive("/templates")
                          ? "text-white font-medium bg-white/10"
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
                        "w-full justify-start text-base transition-colors py-3",
                        isActive("/pricing")
                          ? "text-white font-medium bg-white/10"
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
                        "w-full justify-start text-base transition-colors py-3",
                        isActive("/gallery")
                          ? "text-white font-medium bg-white/10"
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