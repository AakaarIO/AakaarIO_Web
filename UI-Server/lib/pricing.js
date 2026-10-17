'use client';

// lib/pricing.js — the pricing API (API-Server/app/billing). The price book is
// the single source for every price, credit, feature and add-on on /pricing.

import { ApiError, authToken } from './sitehost';

const BASE = '/api/v1/app/pricing';

function apiBase() {
  return (process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000').replace(/\/$/, '');
}

async function call(path, { method = 'GET', body, signal } = {}) {
  const token = authToken();
  let res;
  try {
    res = await fetch(`${apiBase()}${BASE}${path}`, {
      method,
      signal,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new ApiError(0, 'OFFLINE', 'Can’t reach the pricing service. Check your connection and try again.');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty */
  }
  if (!res.ok) {
    if (res.status === 404 && !data?.error) throw new ApiError(404, 'NOT_INSTALLED', 'Pricing isn’t on this API server yet — restart the API server.');
    if (res.status === 429) throw new ApiError(429, 'RATE_LIMITED', 'Too many requests — please wait a minute and try again.');
    const detail = Array.isArray(data?.detail) ? data.detail.map((d) => d.msg).join('; ') : data?.detail;
    throw new ApiError(res.status, data?.error?.code || `HTTP_${res.status}`, data?.error?.message || detail || `The server answered ${res.status}.`);
  }
  if (data === null) throw new ApiError(res.status, 'BAD_RESPONSE', 'The pricing service answered with an empty response.');
  return data;
}

export const pricingApi = {
  /** All four variants at once, so the toggles switch instantly: { 'INR:month': book, … }. */
  async allBooks(signal) {
    const combos = [['INR', 'month'], ['INR', 'year'], ['USD', 'month'], ['USD', 'year']];
    const books = await Promise.all(combos.map(([c, i]) => call(`/book?currency=${c}&interval=${i}`, { signal })));
    return Object.fromEntries(combos.map(([c, i], n) => [`${c}:${i}`, books[n]]));
  },
  inquiry: (body) => call('/inquiries', { method: 'POST', body }),
  me: () => call('/me'),
  signedIn: () => !!authToken(),
};

// ── formatting (one place, so cards, matrix and FAQ agree) ──
export function money(amount, currency, { cents } = {}) {
  if (amount === 0) return currency === 'INR' ? '₹0' : '$0';
  const whole = Number.isInteger(amount);
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: whole && !cents ? 0 : 2,
    maximumFractionDigits: whole && !cents ? 0 : 2,
  }).format(amount);
}
export const inr = (n) => money(n, 'INR');
export const num = (n) => new Intl.NumberFormat('en-IN').format(n);
