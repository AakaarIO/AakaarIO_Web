'use client';

// "Signed in" toast, shown once per session when the editor opens with a
// login token. Uses the editor's theme tokens (light/dark), shows the
// account's email (read from the token's payload — display only, nothing is
// trusted from it), sits just under the floating top bar, and counts down
// with a thin brand-coloured progress line. Click it to dismiss early.

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, X } from 'lucide-react';

export const LOGIN_TOAST_MS = 2000;

// The email inside the JWT payload, for display. Never used for auth.
function tokenEmail() {
  try {
    const token = localStorage.getItem('authToken');
    const part = token?.split('.')[1];
    if (!part) return null;
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
    return typeof json.email === 'string' ? json.email : null;
  } catch {
    return null;
  }
}

export function LoginToast({ showLoginToast, onClose }) {
  const [email] = useState(() => (typeof window === 'undefined' ? null : tokenEmail()));

  return (
    <AnimatePresence>
      {showLoginToast && (
        <div className="fixed inset-x-0 z-[9999] flex justify-center px-4 pointer-events-none" style={{ top: 'calc(var(--chrome-gap, 12px) + var(--chrome-top-h, 52px) + 12px)' }}>
          <motion.div
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            onClick={onClose}
            className="relative flex items-center gap-3 w-[360px] max-w-full pl-3 pr-2 py-2.5 overflow-hidden rounded-2xl border border-[var(--s-border)] bg-[var(--s-pop)] text-[var(--s-text)] shadow-[var(--s-shadow)] pointer-events-auto cursor-pointer select-none"
          >
            <span className="flex items-center justify-center w-9 h-9 rounded-full shrink-0 bg-[var(--s-active)] text-[var(--s-accent)]">
              <span className="flex items-center justify-center w-5 h-5 rounded-full bg-[var(--s-accent)] text-white">
                <Check size={13} strokeWidth={3} />
              </span>
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-[13.5px] font-semibold leading-tight">Signed in</span>
              <span className="block mt-0.5 text-[12px] text-[var(--s-muted)] truncate">{email ? `Welcome back, ${email}` : 'Welcome to Aakaar.io — let’s build something.'}</span>
            </span>
            <span className="flex items-center justify-center w-7 h-7 rounded-lg shrink-0 text-[var(--s-faint)] hover:text-[var(--s-text)] hover:bg-[var(--s-hover)]" aria-hidden="true">
              <X size={14} />
            </span>
            {/* time-left line */}
            <motion.span
              className="absolute left-0 bottom-0 h-[2px] bg-[var(--s-accent)]"
              initial={{ width: '100%' }}
              animate={{ width: '0%' }}
              transition={{ duration: LOGIN_TOAST_MS / 1000, ease: 'linear' }}
            />
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
