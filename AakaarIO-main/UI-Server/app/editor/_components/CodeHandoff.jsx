'use client';

/**
 * CodeHandoff
 * ----------------------------------------
 * Full-screen bridge shown between clicking "Continue to Code" in
 * Canvas.io and the /code IDE mounting, so the handoff reads as one
 * continuous move (agents picking up the plan) instead of a blank jump
 * cut on route change.
 */

import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { LogoMark } from '@/components/landing/sections/Footer';

const STEPS = ['Packaging your design', 'Briefing the Frontend & Backend agents', 'Setting up the database', 'Opening the workspace'];

const STEP_MS = 420;

export default function CodeHandoff({ onDone }) {
  const [done, setDone] = useState(0);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (done >= STEPS.length) {
      const t = setTimeout(() => onDoneRef.current(), 500);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setDone((d) => d + 1), STEP_MS);
    return () => clearTimeout(t);
  }, [done]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.35 }}
      className="fixed inset-0 z-[999] flex flex-col items-center justify-center bg-black"
    >
      <motion.div
        initial={{ scale: 0.85, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        className="flex flex-col items-center gap-8"
      >
        <motion.div
          animate={{ scale: [1, 1.08, 1] }}
          transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
          style={{ filter: 'drop-shadow(0 0 24px rgba(var(--c-main-rgb), 0.45))' }}
        >
          <LogoMark />
        </motion.div>

        <div className="flex flex-col gap-3 min-w-[260px]">
          {STEPS.map((label, i) => {
            const active = i < done;
            const current = i === done;
            return (
              <div key={label} className="flex items-center gap-3">
                <span
                  className="flex items-center justify-center w-5 h-5 rounded-full border shrink-0 transition-colors"
                  style={{
                    borderColor: active ? 'var(--c-main)' : 'rgba(255,255,255,0.18)',
                    background: active ? 'var(--c-main)' : 'transparent',
                  }}
                >
                  {active && <Check size={12} strokeWidth={3} className="text-black" />}
                  {current && !active && <span className="w-1.5 h-1.5 rounded-full bg-white/50 animate-pulse" />}
                </span>
                <span className={`text-sm transition-colors ${active || current ? 'text-white' : 'text-white/35'}`}>{label}</span>
              </div>
            );
          })}
        </div>
      </motion.div>
    </motion.div>
  );
}
