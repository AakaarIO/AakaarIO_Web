/**
 * Footer.jsx
 * ----------------------------------------
 * Global footer component for IntelliCanva.
 * Includes branding, navigation links, and social media.
 */

import React from 'react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { Sparkles, Twitter, Github, Linkedin } from 'lucide-react';

const Footer = () => {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="bg-white border-t border-gray-200 transition-colors duration-500 dark:border-gray-800 dark:bg-gray-800/50">
      <div className="px-4 py-16 mx-auto max-w-7xl sm:px-6 lg:px-8">
        
        {/* CTA Section (Optional, can be toggled via props if needed) */}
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
          <Link 
            to="/prompt-entry"
            className="inline-block px-8 py-4 text-base font-semibold text-white bg-gradient-to-r from-blue-600 to-purple-600 rounded-full transition-all duration-300 hover:scale-105 hover:shadow-xl"
          >
            Start Building Free
          </Link>
        </motion.div>

        <motion.div
          className="grid grid-cols-2 gap-8 mb-12 md:grid-cols-4"
          initial={{ y: 30, opacity: 0 }}
          whileInView={{ y: 0, opacity: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6, delay: 0.2 }}
        >
          {/* Product Links */}
          <div>
            <h3 className="mb-4 font-semibold text-gray-900 dark:text-white">
              Product
            </h3>
            <ul className="space-y-2 text-sm text-gray-600 dark:text-gray-400">
              <li><Link to="/features" className="transition-colors hover:text-gray-900 dark:hover:text-white">Features</Link></li>
              <li><Link to="/pricing" className="transition-colors hover:text-gray-900 dark:hover:text-white">Pricing</Link></li>
              <li><Link to="/templates" className="transition-colors hover:text-gray-900 dark:hover:text-white">Templates</Link></li>
            </ul>
          </div>

          {/* Company Links */}
          <div>
            <h3 className="mb-4 font-semibold text-gray-900 dark:text-white">
              Company
            </h3>
            <ul className="space-y-2 text-sm text-gray-600 dark:text-gray-400">
              <li><Link to="/about" className="transition-colors hover:text-gray-900 dark:hover:text-white">About</Link></li>
              <li><Link to="/blog" className="transition-colors hover:text-gray-900 dark:hover:text-white">Blog</Link></li>
              <li><Link to="/careers" className="transition-colors hover:text-gray-900 dark:hover:text-white">Careers</Link></li>
            </ul>
          </div>

          {/* Resources Links */}
          <div>
            <h3 className="mb-4 font-semibold text-gray-900 dark:text-white">
              Resources
            </h3>
            <ul className="space-y-2 text-sm text-gray-600 dark:text-gray-400">
              <li><Link to="/docs" className="transition-colors hover:text-gray-900 dark:hover:text-white">Documentation</Link></li>
              <li><Link to="/tutorials" className="transition-colors hover:text-gray-900 dark:hover:text-white">Tutorials</Link></li>
              <li><Link to="/support" className="transition-colors hover:text-gray-900 dark:hover:text-white">Support</Link></li>
            </ul>
          </div>

          {/* Legal Links */}
          <div>
            <h3 className="mb-4 font-semibold text-gray-900 dark:text-white">
              Legal
            </h3>
            <ul className="space-y-2 text-sm text-gray-600 dark:text-gray-400">
              <li><Link to="/privacy" className="transition-colors hover:text-gray-900 dark:hover:text-white">Privacy</Link></li>
              <li><Link to="/terms" className="transition-colors hover:text-gray-900 dark:hover:text-white">Terms</Link></li>
              <li><Link to="/security" className="transition-colors hover:text-gray-900 dark:hover:text-white">Security</Link></li>
            </ul>
          </div>
        </motion.div>

        {/* Bottom Section */}
        <div className="flex flex-col gap-4 items-center pt-8 border-t border-gray-200 dark:border-gray-700 sm:flex-row sm:justify-between">
          <Link to="/" className="flex gap-3 items-center group">
            <div className="flex justify-center items-center w-10 h-10 bg-gradient-to-br from-cyan-400 to-blue-500 rounded-xl shadow-lg transition-transform group-hover:scale-110">
              <Sparkles className="w-6 h-6 text-white" />
            </div>
            <span className="text-xl font-bold">
              <span className="text-gray-900 dark:text-white">Intelli</span>
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-blue-500">
                Canva
              </span>
            </span>
          </Link>
          
          <p className="text-sm text-gray-600 dark:text-gray-400">
            © {currentYear} IntelliCanva. All rights reserved.
          </p>

          <div className="flex gap-6">
            <a href="#" className="text-gray-600 transition-colors hover:text-gray-900 dark:text-gray-400 dark:hover:text-white">
              <Twitter className="w-5 h-5" />
            </a>
            <a href="#" className="text-gray-600 transition-colors hover:text-gray-900 dark:text-gray-400 dark:hover:text-white">
              <Github className="w-5 h-5" />
            </a>
            <a href="#" className="text-gray-600 transition-colors hover:text-gray-900 dark:text-gray-400 dark:hover:text-white">
              <Linkedin className="w-5 h-5" />
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
