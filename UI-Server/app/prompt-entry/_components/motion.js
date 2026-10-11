'use client';

import { useEffect, useLayoutEffect } from 'react';
import gsap from 'gsap';
import { prefersReducedMotion as reducedSetting } from '@/lib/userSettings';

// useLayoutEffect warns during server rendering; fall back to useEffect there.
export const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

// The system setting, or the app's own "Reduce motion" switch (/settings).
export function prefersReducedMotion() {
  return reducedSetting();
}

// The page is drawn at 75% on desktop (CSS zoom). Pointer positions are in
// screen pixels; divide by this to get the element's own pixels.
export function cssZoom(el) {
  return (el && el.currentCSSZoom) || 1;
}

export function hasFinePointer() {
  return typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches;
}

// Easing tokens from design-kit/03-MOTION-SYSTEM.md, as GSAP eases.
export const EASE = {
  outExpo: 'expo.out',
  outQuart: 'power3.out',
  inOutQuart: 'power4.inOut',
  inQuart: 'power3.in',
};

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

// Card highlight that follows the pointer (design-kit 08). Sets --mx/--my on
// the hovered element; the CSS draws the radial light.
export function trackSpotlight(e) {
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  const z = cssZoom(el);
  el.style.setProperty('--mx', `${(e.clientX - r.left) / z}px`);
  el.style.setProperty('--my', `${(e.clientY - r.top) / z}px`);
}

// Moves the glass highlight (see .glass in prompt-entry.module.css) toward
// the pointer, like the light on iOS glass surfaces.
export function trackGlass(e) {
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  const z = cssZoom(el);
  el.style.setProperty('--gx', `${(e.clientX - r.left) / z}px`);
  el.style.setProperty('--gy', `${(e.clientY - r.top) / z}px`);
}
