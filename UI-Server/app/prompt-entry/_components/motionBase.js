'use client';

// Motion helpers that need no animation library — safe to import from shared
// chrome (ConsoleHeader, page shells) without pulling GSAP into every page.
// motion.js re-exports these and adds the GSAP-based ones.

import { useEffect, useLayoutEffect } from 'react';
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
