'use client';

// lib/creditsLive.js — the live credit balance shown while the builder works.
//
// Every AI endpoint is metered by the API (app/ace): it holds the task's
// maximum budget when the request starts and charges what was really used when
// it ends (X-Credits-Charged). This watches those requests — one fetch wrapper,
// installed once — so the balance updates as each step of the plan runs,
// without every caller having to report it. Amounts always come from the
// server; the browser only displays them.

import { creditsApi } from './credits';
import { authToken } from './sitehost';

const AI_PATHS = [
  '/api/v1/app/design/',
  '/api/v1/app/generate-full',
  '/api/v1/app/backend/generate',
  '/api/v1/app/blueprint/generate',
  '/api/v1/app/blueprint/followups',
  '/api/v1/app/agents/blueprint',
  '/api/v1/app/agents/pipeline',
  '/api/v1/app/boss/runs',
];

const state = { available: null, reserved: 0, inFlight: 0, lastCharge: null, error: null };
const listeners = new Set();
let installed = false;
let poll = null;

function emit() {
  const snap = { ...state };
  listeners.forEach((fn) => fn(snap));
}

export async function refreshCredits() {
  if (typeof window === 'undefined' || !authToken()) return;
  try {
    const w = await creditsApi.wallet();
    state.available = w.available;
    state.reserved = w.reserved;
    state.error = null;
  } catch (e) {
    state.error = e.message;
  }
  emit();
}

function isAiCall(url, method) {
  if (!url || (method || 'GET').toUpperCase() !== 'POST') return false;
  return AI_PATHS.some((p) => url.includes(p)) && !url.includes('/health');
}

function startPolling() {
  if (poll) return;
  refreshCredits(); // the hold appears as soon as the server has reserved it
  poll = setInterval(refreshCredits, 1500);
}

function stopPolling() {
  clearInterval(poll);
  poll = null;
}

export function installCreditsWatcher() {
  if (installed || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  installed = true;
  const original = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input?.url;
    const method = init?.method || (typeof input === 'object' ? input?.method : 'GET');
    if (!isAiCall(url, method)) return original(input, init);
    state.inFlight += 1;
    emit();
    startPolling();
    try {
      const res = await original(input, init);
      const charged = res.headers.get('X-Credits-Charged');
      if (charged != null) state.lastCharge = { credits: Number(charged), at: Date.now(), task: res.headers.get('X-ACE-Task-Id') };
      return res;
    } finally {
      state.inFlight = Math.max(0, state.inFlight - 1);
      if (!state.inFlight) stopPolling();
      // Streams settle when they finish; one more read catches that too.
      refreshCredits();
      setTimeout(refreshCredits, 1200);
    }
  };
}

export function subscribeCredits(fn) {
  listeners.add(fn);
  fn({ ...state });
  return () => listeners.delete(fn);
}
