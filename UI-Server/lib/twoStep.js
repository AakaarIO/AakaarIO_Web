'use client';

// lib/twoStep.js — two-step verification, for /workspace/verify.
// Errors carry the HTTP status and the server's `code`; `step` says which call failed.

import { API_BASE, authHeaders } from '@/lib/api';

const MESSAGES = { TWOFA_ON: 'Two-step verification is already on.', 429: 'Too many tries. Wait a minute, then use a new code.' };

async function call(path, { method = 'GET', body, step } = {}) {
  let res;
  try {
    res = await fetch(`${API_BASE.replace(/\/$/, '')}/api/v1/app${path}`, {
      method,
      headers: { ...authHeaders(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw Object.assign(new Error('We couldn’t reach the server. Check your connection and try again.'), { status: 0, step });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = MESSAGES[res.status] || MESSAGES[data.code] || data.message || data.statusText || `Something went wrong (${res.status}). Please try again.`;
    throw Object.assign(new Error(message), { status: res.status, code: data.code, step });
  }
  return data;
}

export const twoStep = {
  status: () => call('/orion/verify'), // { uid, email, twofa }
  setup: async (uid) => { const r = await call(`/user/auth/2fa/${uid}`); return { qr: r.data, key: r.setup_key || '' }; },
  confirm: (uid, code) =>
    call(`/user/auth/2fa/${uid}`, { method: 'POST', body: { code }, step: 'confirm' }).catch((e) => {
      // A wrong code answers 401 here; it isn't a sign-in problem.
      throw e.status === 401 ? Object.assign(new Error('That code isn’t right. Codes change every 30 seconds.'), { status: 422, step: 'confirm' }) : e;
    }),
  verify: (code) => call('/orion/verify', { method: 'POST', body: { code }, step: 'verify' }), // { redirect }
};
