'use client';

import React from 'react';
import { motion } from 'framer-motion';
import {
  X,
  Monitor,
  Smartphone,
  Tablet,
} from 'lucide-react';
import { elementInlineStyle, isImage } from '../_lib/elementStyle';

// --- Responsive Compare (Figma Sites-style breakpoint view) --------------
// Desktop / Tablet / Mobile, side by side, read-only preview of the active
// page — proportional scaling of the same absolute design, not true reflow
// (this tool has no constraints/auto-layout yet), but enough for a layman
// to see "does this still look OK narrow" without switching devices one at
// a time the way the single-device Live Preview requires.
const BREAKPOINTS = [
  { id: 'desktop', label: 'Desktop', range: '1440 and up', width: 1440, Icon: Monitor },
  { id: 'tablet', label: 'Tablet', range: '768 – 1439', width: 834, Icon: Tablet },
  { id: 'mobile', label: 'Mobile', range: 'up to 767', width: 390, Icon: Smartphone },
];

function ResponsiveFrame({ bp, container, kids }) {
  const contentScale = Math.min(1, bp.width / (container.width || bp.width));
  const frameHeight = Math.min(760, (container.height || 600) * contentScale + 24);
  return (
    <div className="flex flex-col flex-shrink-0 gap-2" style={{ width: bp.width * contentScale + 2 }}>
      <div className="flex items-center gap-2 px-1 text-xs text-gray-400">
        <bp.Icon size={13} />
        <span className="font-semibold text-white">{bp.label}</span>
        <span className="text-gray-600">· {bp.range}</span>
      </div>
      <div
        className="relative overflow-hidden bg-[#0a0a0a] border border-white/10 rounded-xl shadow-2xl"
        style={{ width: bp.width * contentScale, height: frameHeight }}
      >
        <div className="w-full h-full overflow-y-auto scrollbar-none">
          <div className="relative" style={{ width: bp.width, height: (container.height || 600) * contentScale }}>
            <div
              className="absolute top-0 left-0"
              style={{ width: container.width, height: container.height, transform: `scale(${contentScale})`, transformOrigin: 'top left' }}
            >
              {kids.map((el) => {
                const relX = el.x - container.x;
                const relY = el.y - container.y;
                const specificClasses =
                  el.type === 'button' ? 'justify-center font-medium' : el.type === 'input' ? 'px-4' : el.type === 'logo' ? 'gap-2 font-bold' : '';
                return (
                  <div
                    key={el.id}
                    className={`absolute flex items-center ${specificClasses} ${el.style}`}
                    style={{ ...elementInlineStyle(el), left: relX, top: relY, width: el.width, height: el.height }}
                  >
                    {isImage(el) ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={el.content} alt="" className="w-full h-full" style={{ objectFit: el.css?.objectFit || 'cover', borderRadius: 'inherit' }} />
                    ) : (
                      el.content
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ResponsiveCompare({ elements, onClose }) {
  const container = elements.find((el) => el.type === 'container') || { id: 'fallback', x: 0, y: 0, width: 800, height: 600 };
  const kids = elements.filter((el) => el.id !== container.id);

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[5000] flex flex-col bg-black/95 backdrop-blur-xl">
      <div className="flex items-center justify-between p-4 border-b border-white/10 bg-black/50">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Monitor size={16} /> Responsive Preview
        </div>
        <button
          onClick={onClose}
          className="flex items-center gap-2 px-4 py-2 text-sm font-bold text-red-400 transition-all border rounded-xl bg-red-500/20 hover:bg-red-500/30 border-red-500/20"
        >
          <X size={16} /> Exit
        </button>
      </div>
      <div className="flex items-start flex-1 gap-8 p-8 overflow-auto">
        {BREAKPOINTS.map((bp) => (
          <ResponsiveFrame key={bp.id} bp={bp} container={container} kids={kids} />
        ))}
      </div>
    </motion.div>
  );
}
