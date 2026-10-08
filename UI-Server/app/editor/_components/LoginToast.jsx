'use client';

import { motion, AnimatePresence } from 'framer-motion';
import { Check } from 'lucide-react';

export function LoginToast({ showLoginToast }) {
  return (
    <>
      {/* Welcome Toast Notification */}
      <AnimatePresence>
        {showLoginToast && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="fixed top-6 left-1/2 -translate-x-1/2 z-[9999] flex items-center gap-3 px-6 py-4 bg-gradient-to-r from-green-600 to-emerald-600 text-white rounded-xl shadow-2xl"
          >
            <div className="flex items-center justify-center w-6 h-6 rounded-full bg-white/20">
              <Check size={16} className="text-white" />
            </div>
            <span className="font-semibold">You're logged in! Welcome to Aakaar.io World 🎉</span>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
