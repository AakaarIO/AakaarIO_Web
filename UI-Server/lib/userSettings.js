'use client';

// User settings — one place for the app-wide preferences people control from
// /settings, saved in this browser.
//
//   getSettings()             current values (defaults filled in)
//   setSettings(patch)        save + notify every open page (and other tabs)
//   resetSettings()           back to the defaults
//   useUserSettings()         React hook; re-renders when settings change
//   prefersReducedMotion()    the system setting OR the "Reduce motion" switch
//
// Older per-feature keys stay where they are (Arix's canvas tips, the
// builder's cursor/glyphs, the editor theme); /settings reads and writes
// those directly so nothing has to migrate.

import { useSyncExternalStore } from 'react';

const KEY = 'aakaario:settings';
const EVENT = 'aakaario:settings';

export const DEFAULT_SETTINGS = {
  bolt: true, // Bolt, the robot guide on the builder page
  boltExplain: true, // …explains things you hover
  boltRoutine: true, // …walks, works on his laptop, listens to music when idle
  pip: true, // Pip, the penguin guide on Deployer.io
  pipExplain: true, // …explains things you hover
  pipRoutine: true, // …strolls, works on the laptop, listens to music when idle
  boltMaint: true, // Bolt on Maintenance.io's Projects panel, watching all projects
  boltMaintExplain: true, // …explains projects, fixes and tasks you hover
  boltMaintRoutine: true, // …strolls, works on the laptop, listens to music when idle
  miso: true, // Miso, the cat guide on Maintenance.io
  misoExplain: true, // …explains monitoring, health and costs you hover
  misoRoutine: true, // …strolls, works on the laptop, listens to music when idle
  arix: true, // Arix, the fox agent in the Canvas editor
  arixRoutine: true, // …walks around and does activities when idle
  authMascots: true, // the 3D mascots on the sign-in / sign-up pages
  reduceMotion: false, // calm everything down, whatever the system says
};

let cacheRaw = null;
let cacheValue = DEFAULT_SETTINGS;

function read() {
  let raw = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    /* storage blocked — defaults */
  }
  if (raw === cacheRaw) return cacheValue; // stable snapshot for React
  cacheRaw = raw;
  try {
    const saved = JSON.parse(raw || 'null');
    cacheValue = { ...DEFAULT_SETTINGS, ...(saved && typeof saved === 'object' ? saved : {}) };
  } catch {
    cacheValue = DEFAULT_SETTINGS;
  }
  return cacheValue;
}

export function getSettings() {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  return read();
}

export function setSettings(patch) {
  const next = { ...getSettings(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage blocked — the change still applies until reload */
    cacheRaw = JSON.stringify(next);
    cacheValue = next;
  }
  window.dispatchEvent(new Event(EVENT));
  return next;
}

export function resetSettings() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* storage blocked */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange) {
  const onStorage = (e) => (e.key === null || e.key === KEY) && onChange();
  window.addEventListener(EVENT, onChange);
  window.addEventListener('storage', onStorage); // other tabs
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

export function useUserSettings() {
  return useSyncExternalStore(subscribe, getSettings, () => DEFAULT_SETTINGS);
}

export function prefersReducedMotion() {
  if (typeof window === 'undefined') return false;
  return getSettings().reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
