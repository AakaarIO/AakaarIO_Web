'use client';

// The accent colour shared by AakaarIO and its CRM. The work happens in
// public/brand/brand-sync.js (loaded by both apps, before paint); this is the
// React-side view of it for the Settings picker.
//
//   ACCENTS            the offered swatches (first = the brand default)
//   useAccent()        current accent hex, re-renders when it changes anywhere
//   setAccent(hex)     save + apply; null goes back to the default

import { useSyncExternalStore } from 'react';

const KEY = 'aakaario:brand';
const EVENT = 'aakaario:brand';

export const DEFAULT_ACCENT = '#ff6b00';
export const ACCENTS = [
  { hex: DEFAULT_ACCENT, name: 'Aakaar orange' },
  { hex: '#3b82f6', name: 'Blue' },
  { hex: '#8b5cf6', name: 'Violet' },
  { hex: '#10b981', name: 'Emerald' },
  { hex: '#ec4899', name: 'Pink' },
  { hex: '#06b6d4', name: 'Cyan' },
  { hex: '#eab308', name: 'Gold' },
];

function read() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || 'null')?.main || DEFAULT_ACCENT;
  } catch {
    return DEFAULT_ACCENT;
  }
}

function subscribe(onChange) {
  const onStorage = (e) => (e.key === null || e.key === KEY) && onChange();
  window.addEventListener(EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

export function useAccent() {
  return useSyncExternalStore(subscribe, read, () => DEFAULT_ACCENT);
}

export function setAccent(hex) {
  const value = hex && hex.toLowerCase() !== DEFAULT_ACCENT ? hex : null;
  if (window.aakaarioBrand) {
    window.aakaarioBrand.set(value);
    return;
  }
  try {
    if (value) localStorage.setItem(KEY, JSON.stringify({ main: value }));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage blocked */
  }
  window.dispatchEvent(new Event(EVENT));
}
