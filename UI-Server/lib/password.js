'use client';

// lib/password.js — forgot / change password (API-Server/app/core/password_reset.py).
//   POST /api/v1/app/user/auth/password/forgot  {email}            → same answer for every email
//   POST …/verify  {email, code}                                    → {reset_token}
//   POST …/reset   {reset_token, password}
//   POST …/change  {current_password, new_password}   (signed in)
// Errors carry the server's stable `code` (WRONG_CODE, TOO_MANY_ATTEMPTS, WEAK_PASSWORD, …).

const API = () => `${(process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000').replace(/\/$/, '')}/api/v1/app/user/auth/password`;

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Length is the only rule, and the server enforces the same one. The strength
// meter informs; it never blocks. Returns what to fix, or '' when it's fine.
export const passwordProblem = (p) => (!p ? 'Choose a password.' : p.trim().length < 8 ? 'Use at least 8 characters.' : p.length > 128 ? 'Use at most 128 characters.' : '');

export const strength = (p) => [p.length >= 8, /[A-Z]/.test(p), /[a-z]/.test(p), /\d/.test(p), /[^A-Za-z0-9]/.test(p)].filter(Boolean).length;
export const strengthTone = (n) => (n <= 2 ? 'weak' : n <= 3 ? 'medium' : n <= 4 ? 'strong' : 'great');
export const strengthLabel = (n) => (n === 0 ? '' : n <= 2 ? 'Weak' : n <= 3 ? 'Medium' : n <= 4 ? 'Strong' : 'Very strong');

async function post(path, body, token) {
  let res;
  try {
    res = await fetch(`${API()}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('We couldn’t reach the server. Check your connection and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 429 && !data.message) throw Object.assign(new Error('Too many tries — please wait a minute and try again.'), { code: 'RATE_LIMITED' });
    if (res.status === 401 && !data.message) throw Object.assign(new Error('Your session has expired. Sign in again.'), { code: 'SIGNED_OUT' });
    const detail = Array.isArray(data.detail) ? 'Check the details you entered.' : data.detail;
    throw Object.assign(new Error(data.message || detail || `Something went wrong (${res.status}). Please try again.`), { code: data.code, status: res.status });
  }
  return data;
}

const token = () => {
  try {
    return localStorage.getItem('authToken');
  } catch {
    return null;
  }
};

export const passwordApi = {
  forgot: (email) => post('/forgot', { email }),
  verify: (email, code) => post('/verify', { email, code }),
  reset: (resetToken, password) => post('/reset', { reset_token: resetToken, password }),
  // A password change signs out every other session; the server returns a
  // fresh token so this one stays signed in.
  change: async (current, next) => {
    const data = await post('/change', { current_password: current, new_password: next }, token());
    try {
      if (data.token) localStorage.setItem('authToken', data.token);
    } catch {}
    return data;
  },
};
