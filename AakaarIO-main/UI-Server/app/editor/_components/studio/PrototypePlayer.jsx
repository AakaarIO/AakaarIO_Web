'use client';

// Present mode: plays the prototype. Shows one frame at a time, fitted to
// the screen; clicking (or hovering) an element with an interaction opens
// its target frame with the chosen animation. Back / Esc / frame list.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, X, ChevronDown } from 'lucide-react';
import { ElementContent } from '../canvas/NodeView';
import { subtree } from '../../_engine/components';
import { Menu } from './ui';

const VARIANTS = {
  instant: { initial: { opacity: 1 }, animate: { opacity: 1 }, exit: { opacity: 1 }, transition: { duration: 0 } },
  dissolve: { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.3 } },
  'slide-left': { initial: { x: '100%' }, animate: { x: 0 }, exit: { x: '-30%', opacity: 0 }, transition: { duration: 0.35, ease: [0.2, 0.8, 0.2, 1] } },
  'slide-up': { initial: { y: '100%' }, animate: { y: 0 }, exit: { opacity: 0 }, transition: { duration: 0.35, ease: [0.2, 0.8, 0.2, 1] } },
};

const nameOf = (f, i) => f.screen || (f.content ? String(f.content).slice(0, 30) : `Frame ${i + 1}`);

function Frame({ frame, parts, scale, onNavigate }) {
  return (
    <div className="relative overflow-hidden shadow-2xl" style={{ width: frame.width * scale, height: frame.height * scale }}>
      <div className="absolute left-0 top-0" style={{ width: frame.width, height: frame.height, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
        <div className="absolute inset-0">
          <ElementContent element={frame} />
        </div>
        {parts.map((el, i) => {
          const link = el.link?.to ? el.link : null;
          return (
            <div
              key={el.id}
              className={link ? 'absolute cursor-pointer transition-[filter] hover:brightness-110' : 'absolute'}
              style={{ left: el.x - frame.x, top: el.y - frame.y, width: el.width, height: el.height, zIndex: el.type === 'container' ? i + 100 : i + 500 }}
              onClick={link && (link.trigger || 'click') === 'click' ? () => onNavigate(link) : undefined}
              onMouseEnter={link && link.trigger === 'hover' ? () => onNavigate(link) : undefined}
            >
              <ElementContent element={el} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PrototypePlayer({ elements, startFrameId, onClose }) {
  const frames = useMemo(() => elements.filter((e) => e.type === 'container' && !e.parentId && !e.hidden), [elements]);
  const [stack, setStack] = useState(() => [{ id: startFrameId || frames[0]?.id, transition: 'instant' }]);
  const current = stack[stack.length - 1];
  const frame = frames.find((f) => f.id === current.id) || frames[0];
  const parts = useMemo(() => (frame ? subtree(elements, frame.id).filter((e) => !e.hidden && e.type !== 'connector') : []), [elements, frame]);
  // keep paint order
  const ordered = useMemo(() => {
    const ids = new Set(parts.map((p) => p.id));
    return elements.filter((e) => ids.has(e.id));
  }, [elements, parts]);

  const [viewport, setViewport] = useState({ w: 1200, h: 800 });
  useEffect(() => {
    const measure = () => setViewport({ w: window.innerWidth - 80, h: window.innerHeight - 120 });
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Focus moves into the dialog when it opens (and back when it closes), so
  // keys go to the player rather than whatever was focused behind it.
  const dialog = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    dialog.current?.focus();
    return () => prev?.focus?.();
  }, []);

  const navigate = useCallback((link) => setStack((s) => [...s, { id: link.to, transition: link.transition || 'dissolve' }]), []);
  const back = useCallback(() => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)), []);
  useEffect(() => {
    // Fallback for keys that arrive while focus is elsewhere.
    const onKey = (e) => {
      if (dialog.current?.contains(e.target)) return; // handled by onKeyDown
      if (e.key === 'Escape') onClose();
      if (e.key === 'Backspace' || e.key === 'ArrowLeft') back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, back]);

  if (!frame) {
    return (
      <div className="fixed inset-0 z-[8000] flex items-center justify-center bg-[#111] text-white" onClick={onClose}>
        Add a frame to present.
      </div>
    );
  }
  const scale = Math.min(1, viewport.w / frame.width, viewport.h / frame.height);
  const v = VARIANTS[current.transition] || VARIANTS.dissolve;

  return (
    <div
      ref={dialog}
      tabIndex={-1}
      aria-modal="true"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
        if (e.key === 'Backspace' || e.key === 'ArrowLeft') back();
      }}
      className="fixed inset-0 z-[8000] flex flex-col bg-[#1e1e20] text-white outline-none"
      role="dialog"
      aria-label="Prototype"
    >
      <div className="flex items-center h-12 gap-2 px-3 border-b border-white/10 shrink-0">
        <button type="button" onClick={back} disabled={stack.length < 2} title="Back" className="flex items-center justify-center w-8 h-8 rounded-md hover:bg-white/10 disabled:opacity-30">
          <ArrowLeft size={18} />
        </button>
        <Menu
          width={240}
          trigger={({ toggle }) => (
            <button type="button" onClick={toggle} className="inline-flex items-center gap-1 h-8 px-2 rounded-md text-[13px] font-medium hover:bg-white/10">
              {nameOf(frame, frames.indexOf(frame))} <ChevronDown size={14} />
            </button>
          )}
          items={frames.map((f, i) => ({ label: nameOf(f, i), checked: f.id === frame.id, onClick: () => setStack((s) => [...s, { id: f.id, transition: 'instant' }]) }))}
        />
        <span className="text-[12px] text-white/50">Click highlighted elements to navigate · Esc to close</span>
        <button type="button" onClick={onClose} title="Close (Esc)" className="flex items-center justify-center w-8 h-8 ml-auto rounded-md hover:bg-white/10">
          <X size={18} />
        </button>
      </div>
      <div className="relative flex items-center justify-center flex-1 overflow-hidden">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div key={`${frame.id}-${stack.length}`} initial={v.initial} animate={v.animate} exit={v.exit} transition={v.transition}>
            <Frame frame={frame} parts={ordered} scale={scale} onNavigate={navigate} />
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
