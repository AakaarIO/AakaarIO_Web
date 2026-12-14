'use client';

// lib/orion.js — ORION, the CRM (API-Server/app/api/orion.py).
//
// The planet orb in the top navigation (ConsoleHeader → OrionButton) opens
// /workspace/crm, which asks the API for a one-time sign-in link and lands the
// user in the CRM already signed in, with the same account.
//
//   GET  /api/v1/app/orion/status  → { available, entitled, plan, planName, orionPlan, orionUntil, orionEnded, configured, online, crmUrl, upgradeRequired,
//                                      account: { name, email }, workspace: { live_apps, monitored_projects } }
//   POST /api/v1/app/orion/sso     → { redirect }   402 UPGRADE_REQUIRED · 503 NOT_CONFIGURED / CRM_OFFLINE · 401 signed out
//   (404 NOT_AVAILABLE: the API predates ORION)
//
// Errors carry the HTTP status and the server's stable `code`.

import { API_BASE, ENDPOINTS, authHeaders } from '@/lib/api';

export const CRM_PATH = '/workspace/crm';
// ORION on its own, by the month or year
export const ORION_PLAN_PATH = '/workspace/orion-plan';
// ORION's invitation page sends people here with ?join=1: sign in, then straight back.
export const JOIN_KEY = 'orion:join';
// set by the header's Orion pill when it plays its warp, so the launcher skips the long splash
export const WARP_KEY = 'orion:warped';

async function call(path, method = 'GET') {
  let res;
  try {
    res = await fetch(`${API_BASE.replace(/\/$/, '')}/api/v1/app/orion${path}`, { method, headers: authHeaders() });
  } catch {
    throw Object.assign(new Error('We couldn’t reach the server. Check your connection and try again.'), { status: 0 });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // An API without the ORION routes (older server build) answers 404.
    if (res.status === 404) throw Object.assign(new Error('ORION isn’t available on this server yet. Ask your administrator to update AakaarIO.'), { status: 404, code: 'NOT_AVAILABLE' });
    const message = data.message || (typeof data.detail === 'string' ? data.detail : '') || `Something went wrong (${res.status}). Please try again.`;
    throw Object.assign(new Error(message), { status: res.status, code: data.code });
  }
  return data;
}

export const orionApi = {
  status: () => call('/status'),
  // member: joining a company's ORION, with no ORION plan of one's own
  signIn: ({ member = false } = {}) => call(`/sso${member ? '?member=true' : ''}`, 'POST'),
};

// Signing in to (or creating) the AakaarIO account from inside ORION — the
// same calls and rules as /login and /signup (multipart form, token back).
async function account(path, fields) {
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => form.append(k, v));
  let res;
  try {
    res = await fetch(`${API_BASE.replace(/\/$/, '')}${path}`, { method: 'POST', body: form });
  } catch {
    throw new Error('We couldn’t reach the server. Check your connection and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Two-step verification is on for this account: the form asks for the code next.
    if (data.code === 'TOTP_REQUIRED') throw Object.assign(new Error('Enter the 6-digit code from your authenticator app.'), { code: data.code });
    if (data.code === 'TOTP_INVALID') throw Object.assign(new Error('That code isn’t right. Codes change every 30 seconds.'), { code: data.code });
    if (path === ENDPOINTS.login && (res.status === 401 || res.status === 404)) throw new Error('That email and password don’t match.');
    if (res.status === 429) throw new Error('Too many attempts — please wait a minute and try again.');
    const detail = typeof data.detail === 'string' ? data.detail : data.detail?.message || '';
    throw new Error(data.message || detail || `Something went wrong (${res.status}). Please try again.`);
  }
  if (!data.token) throw new Error('Signed in, but no session came back. Please try again.');
  try {
    localStorage.setItem('authToken', data.token);
  } catch {
    throw new Error('This browser is blocking storage, so we can’t keep you signed in.');
  }
  return data;
}

export const aakaarioAccount = {
  signIn: (email, password, totp) => account(ENDPOINTS.login, { email, password, ...(totp ? { totp } : {}) }),
  signUp: (fullname, email, password) => account(ENDPOINTS.signup, { fullname, email, password }),
  googleUrl: () => (process.env.NEXT_PUBLIC_API_GOOGLE_AUTH ? new URL(process.env.NEXT_PUBLIC_API_GOOGLE_AUTH, API_BASE).toString() : ''),
};
