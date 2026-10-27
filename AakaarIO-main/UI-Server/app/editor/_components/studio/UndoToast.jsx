'use client';

import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Trash2 } from 'lucide-react';

// "Deleted · Undo" toast after a delete, above the footer.
export function UndoToast({ show, onUndo }) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 8 }}
          className="absolute bottom-[84px] left-1/2 -translate-x-1/2 z-[60] flex items-center gap-4 px-4 h-11 rounded-xl bg-[#1d1d20] text-white shadow-[var(--s-shadow)] text-[13px]"
        >
          <span className="flex items-center gap-2">
            <Trash2 size={15} className="opacity-70" /> Deleted
          </span>
          <button type="button" onClick={onUndo} className="font-semibold text-[var(--s-accent)] hover:underline">
            Undo
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
