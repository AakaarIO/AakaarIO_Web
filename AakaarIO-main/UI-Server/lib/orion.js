'use client';

// lib/orion.js — ORION, the CRM (API-Server/app/api/orion.py).
//
// The planet orb in the top navigation (ConsoleHeader → OrionButton) opens
// /workspace/crm, which asks the API for a one-time sign-in link and lands the
// user in the CRM already signed in, with the same account.
//
//   GET  /api/v1/app/orion/status  → { available, entitled, plan, planName, orionPlan, configured, online, crmUrl, upgradeRequired,
//                                      account: { name, email }, workspace: { live_apps, monitored_projects } }
//   POST /api/v1/app/orion/sso     → { redirect }   402 UPGRADE_REQUIRED · 503 NOT_CONFIGURED / CRM_OFFLINE · 401 signed out
//   (404 NOT_AVAILABLE: the API predates ORION)
//
// Errors carry the HTTP status and the server's stable `code`.

import { API_BASE, authHeaders } from '@/lib/api';

export const CRM_PATH = '/workspace/crm';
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
  signIn: () => call('/sso', 'POST'),
};
