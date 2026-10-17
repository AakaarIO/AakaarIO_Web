'use client';

import { useEffect } from 'react';
import gsap from 'gsap';
import { EASE, cssZoom, hasFinePointer, prefersReducedMotion } from './motionBase';

export * from './motionBase';

// Pulls an element toward the pointer (design-kit recipe 6). Elastic ease is
// allowed only on the snap-back. Skipped on touch and reduced motion.
export function useMagnetic(ref, strength = 0.25) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !hasFinePointer() || prefersReducedMotion()) return undefined;
    const xTo = gsap.quickTo(el, 'x', { duration: 0.6, ease: EASE.outQuart });
    const yTo = gsap.quickTo(el, 'y', { duration: 0.6, ease: EASE.outQuart });
    const move = (e) => {
      const r = el.getBoundingClientRect();
      const z = cssZoom(el);
      xTo(((e.clientX - (r.left + r.width / 2)) * strength) / z);
      yTo(((e.clientY - (r.top + r.height / 2)) * strength) / z);
    };
    const leave = () => gsap.to(el, { x: 0, y: 0, duration: 0.8, ease: 'elastic.out(1, 0.45)' });
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
    return () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', leave);
      gsap.killTweensOf(el);
    };
  }, [ref, strength]);
}

