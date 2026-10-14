'use client';

// lib/orion.js — Orion's on / off state, shared across the app.
//
// The planet orb in the top navigation (ConsoleHeader → OrionButton) toggles
// it. Any page can follow it:
//
//   const [active, toggle] = useOrion();
//
// The choice is remembered in this browser and kept in sync between tabs.

import { useCallback, useSyncExternalStore } from 'react';

const KEY = 'aakaario:orion';
const EVENT = 'aakaario:orion';

function read() {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

function subscribe(onChange) {
  const onStorage = (e) => {
    if (e.key === KEY) onChange();
  };
  window.addEventListener(EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

export function setOrion(on) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* storage blocked — the event still reaches this tab */
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { active: on } }));
}

export function useOrion() {
  const active = useSyncExternalStore(subscribe, read, () => false);
  const toggle = useCallback(() => setOrion(!read()), []);
  return [active, toggle];
}
