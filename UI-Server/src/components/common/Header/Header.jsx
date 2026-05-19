'use client';

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { Sparkles, Menu, X, ChevronDown, LogOut, User } from 'lucide-react';
import Button from '../../ui/Button/Button.jsx';
import { cn } from '../../../utils/utils';
 
/**
 * Header.jsx
 * ----------------------------------------
 * Shared navigation header for Aakaar.io.
 * Includes logo, desktop navigation, and mobile menu.
 */

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion'; // Import AnimatePresence
import { useNavigate, useLocation, Link } from 'react-router-dom'; // Import useNavigate
import { Sparkles, Menu, X, ChevronDown, LogOut, User } from 'lucide-react'; // Import icons
import Button from '../../ui/Button/Button.jsx';
import { cn } from '../../../utils/utils'; // Import cn utility function

// --- Main Header Component ---

const FloatingHeader = () => {
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toolsDropdownOpen, setToolsDropdownOpen] = useState(false);
  const [templatesDropdownOpen, setTemplatesDropdownOpen] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const headerRef = React.useRef(null);

  const isActive = (path) => pathname === path;

  const navigate = useNavigate();
  const location = useLocation();
  const headerRef = React.useRef(null);

  const isActive = (path) => location.pathname === path;

  // Close all dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (headerRef.current && !headerRef.current.contains(event.target)) {
        setToolsDropdownOpen(false);
        setTemplatesDropdownOpen(false);
        setUserMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Close all dropdowns on route change
  useEffect(() => {
    setToolsDropdownOpen(false);
    setTemplatesDropdownOpen(false);
    setUserMenuOpen(false);
    setMobileMenuOpen(false);
  }, [pathname]);

  }, [location.pathname]);

  // Check if user is logged in
  useEffect(() => {
    const token = localStorage.getItem('authToken');
    setIsLoggedIn(!!token);
  }, []);

  const handleLogout = () => {
    localStorage.removeItem('authToken');
    setIsLoggedIn(false);
    router.push('/');
  };

  useEffect(() => {
    const handleScroll = () => {
      if (toolsDropdownOpen || templatesDropdownOpen || userMenuOpen || mobileMenuOpen) return;
      const isScrolled = window.scrollY > 20;
      setScrolled(prev => prev !== isScrolled ? isScrolled : prev);
    };
    navigate('/');
  };

  // Handle scroll effect
  useEffect(() => {
    const handleScroll = () => {
      // If any dropdown is open, we avoid updating the scrolled state 
      // to prevent unnecessary re-renders that might close the dropdowns
      if (toolsDropdownOpen || templatesDropdownOpen || userMenuOpen || mobileMenuOpen) {
        return;
      }

      const currentScrollY = window.scrollY;
      const isScrolled = currentScrollY > 20;
      
      // Only update state if the scrolled status actually changed
      setScrolled(prev => {
        if (prev !== isScrolled) return isScrolled;
        return prev;
      });
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [toolsDropdownOpen, templatesDropdownOpen, userMenuOpen, mobileMenuOpen]);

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
        ref={headerRef}
        initial={{ y: -100, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.6 }}
        className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[95%] max-w-7xl"
      >
        <motion.div
          animate={{ backdropFilter: scrolled ? 'blur(12px)' : 'blur(8px)' }}
          className={`rounded-4xl border transition-[background-color,border-color,box-shadow,transform] duration-500 ${
          animate={{
            backdropFilter: scrolled ? 'blur(12px)' : 'blur(8px)',
          }}
          className={`rounded-4xl border transition-[background-color,border-color,box-shadow,transform] duration-500  ${
            scrolled
              ? 'shadow-2xl bg-gray-900/90 border-blue-500/30'
              : 'shadow-lg bg-gray-900/80 border-gray-600/30'
          }`}
        >
          <div className="flex items-center justify-between px-10 py-5">
            <Link href="/" className="flex items-center gap-3 group">
            
            {/* ----------------------------------------------------------
                Brand Logo & Name
            ---------------------------------------------------------- */}
            
            <Link to="/" className="flex items-center gap-3 group">
              <div className="flex items-center justify-center w-12 h-12 transition-transform bg-blue-500 shadow-lg rounded-2xl group-hover:scale-110">
                <Sparkles className="text-white w-7 h-7" />
              </div>
              <span className="text-2xl font-bold">
                <span className="text-white">aakaar</span>
                <span className="text-3xl text-blue-500">IO</span>
              </span>
            </Link>

            <nav className="items-center hidden gap-3 lg:flex">
              <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}>
                <Link
                  href="/features"
                  className={cn(
                    "nav-item-glow flex items-center gap-2 px-4 py-2.5 text-base text-white/80 hover:text-white transition-all duration-300 rounded-full hover:bg-white/10 relative overflow-hidden group",
                    isActive('/features') ? 'text-white bg-white/15' : ''
                <span className="text-3xl text-blue-500">
                  IO
                </span>
              </span>
            </Link>

            {/* ----------------------------------------------------------
                Desktop Navigation
            ---------------------------------------------------------- */}
            
            <nav className="items-center hidden gap-3 lg:flex">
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
                  <span className="absolute inset-0 transition-opacity duration-500 opacity-0 bg-gradient-to-r from-cyan-400/0 via-cyan-400/20 to-cyan-400/0 group-hover:opacity-100" />
                  <span className="relative">Features</span>
                </Link>
              </motion.div>

              {/* Tools Dropdown */}
              <div className="relative">
                <motion.button
                  onClick={() => { setToolsDropdownOpen(!toolsDropdownOpen); setTemplatesDropdownOpen(false); }}
                  onClick={() => {
                    setToolsDropdownOpen(!toolsDropdownOpen);
                    setTemplatesDropdownOpen(false);
                  }}
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  className={cn(
                    "nav-item-glow flex items-center gap-1 px-4 py-2.5 text-base text-white/80 hover:text-white transition-all duration-300 rounded-full hover:bg-white/10 relative overflow-hidden group",
                    toolsDropdownOpen ? 'text-white bg-white/15' : ''
                    toolsDropdownOpen
                      ? 'text-white bg-white/15'
                      : ''
                  )}
                >
                  <span className="absolute inset-0 transition-opacity duration-500 opacity-0 bg-gradient-to-r from-cyan-400/0 via-cyan-400/20 to-cyan-400/0 group-hover:opacity-100" />
                  <span className="relative flex items-center gap-2">
                    Tools
                    <motion.div animate={{ rotate: toolsDropdownOpen ? 180 : 0 }} transition={{ duration: 0.2 }}>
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
                      key="tools-dropdown"
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 10 }}
                      className="absolute left-0 w-56 mt-3 overflow-hidden border shadow-2xl top-full rounded-xl backdrop-blur-xl bg-gray-900/95 border-gray-700/50"
                    >
                      <div className="py-3">
                        {[['AI Editor', '/editor'], ['Code Generator', '/generator'], ['Design System', '/designer']].map(([label, href]) => (
                          <motion.button
                            key={href}
                            onClick={() => { router.push(href); setToolsDropdownOpen(false); }}
                            whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255,255,255,0.1)' }}
                            className="w-full px-5 py-3 text-base text-left text-gray-300 transition-all"
                          >
                            {label}
                          </motion.button>
                        ))}
                        <motion.button
                          onClick={() => {
                            navigate('/editor');
                            setToolsDropdownOpen(false);
                          }}
                          whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                          className="w-full px-5 py-3 text-base text-left text-gray-300 transition-all"
                        >
                          AI Editor
                        </motion.button>
                        <motion.button
                          onClick={() => {
                            navigate('/generator');
                            setToolsDropdownOpen(false);
                          }}
                          whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                          className="w-full px-5 py-3 text-base text-left text-gray-300 transition-all"
                        >
                          Code Generator
                        </motion.button>
                        <motion.button
                          onClick={() => {
                            navigate('/designer');
                            setToolsDropdownOpen(false);
                          }}
                          whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                          className="w-full px-5 py-3 text-base text-left text-gray-300 transition-all"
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
                  onClick={() => { setTemplatesDropdownOpen(!templatesDropdownOpen); setToolsDropdownOpen(false); }}
                  onClick={() => {
                    setTemplatesDropdownOpen(!templatesDropdownOpen);
                    setToolsDropdownOpen(false);
                  }}
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  className={cn(
                    "nav-item-glow flex items-center gap-1 px-4 py-2.5 text-base text-white/80 hover:text-white transition-all duration-300 rounded-full hover:bg-white/10 relative overflow-hidden group",
                    templatesDropdownOpen ? 'text-white bg-white/15' : ''
                    templatesDropdownOpen
                      ? 'text-white bg-white/15'
                      : ''
                  )}
                >
                  <span className="absolute inset-0 transition-opacity duration-500 opacity-0 bg-gradient-to-r from-cyan-400/0 via-cyan-400/20 to-cyan-400/0 group-hover:opacity-100" />
                  <span className="relative flex items-center gap-2">
                    Templates
                    <motion.div animate={{ rotate: templatesDropdownOpen ? 180 : 0 }} transition={{ duration: 0.2 }}>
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
                      key="templates-dropdown"
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 10 }}
                      className="absolute left-0 w-56 mt-3 overflow-hidden border shadow-2xl top-full rounded-xl backdrop-blur-xl bg-gray-900/95 border-gray-700/50"
                    >
                      <div className="py-3">
                        {[['SaaS Templates', '/templates/saas'], ['E-commerce', '/templates/ecommerce'], ['Portfolio', '/templates/portfolio']].map(([label, href]) => (
                          <motion.button
                            key={href}
                            onClick={() => { router.push(href); setTemplatesDropdownOpen(false); }}
                            whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255,255,255,0.1)' }}
                            className="w-full px-5 py-3 text-base text-left text-gray-300 transition-all"
                          >
                            {label}
                          </motion.button>
                        ))}
                        <motion.button
                          onClick={() => {
                            navigate('/templates/saas');
                            setTemplatesDropdownOpen(false);
                          }}
                          whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                          className="w-full px-5 py-3 text-base text-left text-gray-300 transition-all"
                        >
                          SaaS Templates
                        </motion.button>
                        <motion.button
                          onClick={() => {
                            navigate('/templates/ecommerce');
                            setTemplatesDropdownOpen(false);
                          }}
                          whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                          className="w-full px-5 py-3 text-base text-left text-gray-300 transition-all"
                        >
                          E-commerce
                        </motion.button>
                        <motion.button
                          onClick={() => {
                            navigate('/templates/portfolio');
                            setTemplatesDropdownOpen(false);
                          }}
                          whileHover={{ x: 4, color: '#ffffff', backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                          className="w-full px-5 py-3 text-base text-left text-gray-300 transition-all"
                        >
                          Portfolio
                        </motion.button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}>
                <Link
                  href="/pricing"
                  className={cn(
                    "nav-item-glow flex items-center gap-2 px-4 py-2.5 text-base text-white/80 hover:text-white transition-all duration-300 rounded-full hover:bg-white/10 relative overflow-hidden group",
                    isActive('/pricing') ? 'text-white bg-white/15' : ''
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
                  <span className="absolute inset-0 transition-opacity duration-500 opacity-0 bg-gradient-to-r from-cyan-400/0 via-cyan-400/20 to-cyan-400/0 group-hover:opacity-100" />
                  <span className="relative">Pricing</span>
                </Link>
              </motion.div>

              <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}>
                <Link
                  href="/gallery"
                  className={cn(
                    "nav-item-glow flex items-center gap-2 px-4 py-2.5 text-base text-white/80 hover:text-white transition-all duration-300 rounded-full hover:bg-white/10 relative overflow-hidden group",
                    isActive('/gallery') ? 'text-white bg-white/15' : ''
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
                  <span className="absolute inset-0 transition-opacity duration-500 opacity-0 bg-gradient-to-r from-cyan-400/0 via-cyan-400/20 to-cyan-400/0 group-hover:opacity-100" />
                  <span className="relative">Gallery</span>
                </Link>
              </motion.div>
            </nav>

            <div className="items-center hidden gap-4 lg:flex">
              {isLoggedIn ? (
            {/* ----------------------------------------------------------
                Action Buttons
            ---------------------------------------------------------- */}
            
            <div className="items-center hidden gap-4 lg:flex">
              {isLoggedIn ? (
                // User is logged in - show user icon and logout
                <div className="relative">
                  <motion.button
                    onClick={() => setUserMenuOpen(!userMenuOpen)}
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    className="flex items-center justify-center w-12 h-12 text-white transition-all bg-blue-500 rounded-full shadow-lg hover:bg-blue-600"
                  >
                    <User className="w-6 h-6" />
                  </motion.button>
                    title="User Menu"
                  >
                    <User className="w-6 h-6" />
                  </motion.button>
                  
                  <AnimatePresence>
                    {userMenuOpen && (
                      <motion.div
                        key="user-menu-dropdown"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 10 }}
                        className="absolute right-0 w-48 mt-3 overflow-hidden border shadow-2xl top-full rounded-xl backdrop-blur-xl bg-gray-900/95 border-gray-700/50"
                      >
                        <div className="py-2">
                          <motion.button
                            onClick={() => { router.push('/editor'); setUserMenuOpen(false); }}
                            whileHover={{ x: 4, backgroundColor: 'rgba(255,255,255,0.1)' }}
                            className="flex items-center w-full gap-2 px-5 py-3 text-base text-left text-gray-300 transition-all"
                          >
                            <Sparkles className="w-4 h-4" /> Open Canvas
                            onClick={() => {
                              navigate('/editor');
                              setUserMenuOpen(false);
                            }}
                            whileHover={{ x: 4, backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                            className="flex items-center w-full gap-2 px-5 py-3 text-base text-left text-gray-300 transition-all"
                          >
                            <Sparkles className="w-4 h-4" />
                            Open Canvas
                          </motion.button>
                          <div className="my-2 border-t border-gray-700/50" />
                          <motion.button
                            onClick={handleLogout}
                            whileHover={{ x: 4, backgroundColor: 'rgba(255,255,255,0.1)' }}
                            className="flex items-center w-full gap-2 px-5 py-3 text-base text-left text-red-400 transition-all"
                          >
                            <LogOut className="w-4 h-4" /> Sign Out
                            whileHover={{ x: 4, backgroundColor: 'rgba(255, 255, 255, 0.1)' }}
                            className="flex items-center w-full gap-2 px-5 py-3 text-base text-left text-red-400 transition-all"
                          >
                            <LogOut className="w-4 h-4" />
                            Sign Out
                          </motion.button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              ) : (
                <>
                  <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}>
                    <Button onClick={() => router.push('/login')} variant="glass" size="default" className="py-3 text-base font-semibold px-7 rounded-2xl">
                      Sign In
                    </Button>
                  </motion.div>
                  <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}>
                    <Button onClick={() => router.push('/signup')} variant="hero" size="default" className="py-3 text-base font-semibold px-7 rounded-2xl">
                      Get Started
                    </Button>
                  </motion.div>
                </>
              )}
            </div>

            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden p-2.5 rounded-lg text-gray-300 hover:text-white hover:bg-white/5 transition-all"
            >
              {mobileMenuOpen ? <X className="w-7 h-7" /> : <Menu className="w-7 h-7" />}
            </button>
          </div>

          <AnimatePresence>
            {mobileMenuOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden border-t lg:hidden border-gray-700/50"
              >
                <nav className="px-6 py-5 space-y-3">
                  {['/', '/features', '/editor', '/templates', '/pricing', '/gallery'].map((href) => {
                    const labels = { '/': 'Home', '/features': 'Features', '/editor': 'Tools', '/templates': 'Templates', '/pricing': 'Pricing', '/gallery': 'Gallery' };
                    return (
                      <motion.div key={href} whileHover={{ x: 4 }} whileTap={{ scale: 0.98 }}>
                        <Button
                          onClick={() => { router.push(href); setMobileMenuOpen(false); }}
                          variant="ghost"
                          className={cn(
                            "justify-start py-3 w-full text-base transition-colors",
                            isActive(href) ? "font-medium text-white bg-white/10" : "text-gray-300 hover:text-white hover:bg-white/5"
                          )}
                        >
                          {labels[href]}
                        </Button>
                      </motion.div>
                    );
                  })}
                  <div className="pt-5 space-y-3 border-t border-gray-700/50">
                    <motion.div whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}>
                      <Button onClick={() => { router.push('/login'); setMobileMenuOpen(false); }} variant="glass" size="default" className="w-full px-5 py-3.5 rounded-2xl font-semibold text-base">
                        Sign In
                      </Button>
                    </motion.div>
                    <motion.div whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}>
                      <Button onClick={() => { router.push('/prompt-entry'); setMobileMenuOpen(false); }} variant="hero" size="default" className="w-full px-5 py-3.5 rounded-2xl font-semibold text-base">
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
      <div className="h-20"></div>
    </>
  );
};

export default FloatingHeader;
