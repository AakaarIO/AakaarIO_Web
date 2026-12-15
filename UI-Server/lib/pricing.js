'use client';

// lib/pricing.js — the pricing API (API-Server/app/billing). The price book is
// the single source for every price, credit, feature and add-on on /pricing.

import { refreshCredits } from './creditsLive';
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

let settling = null;

export const pricingApi = {
  /** All four variants at once, so the toggles switch instantly: { 'INR:month': book, … }. */
  async allBooks(signal) {
    const combos = [['INR', 'month'], ['INR', 'year'], ['USD', 'month'], ['USD', 'year']];
    const books = await Promise.all(combos.map(([c, i]) => call(`/book?currency=${c}&interval=${i}`, { signal })));
    return Object.fromEntries(combos.map(([c, i], n) => [`${c}:${i}`, books[n]]));
  },
  inquiry: (body) => call('/inquiries', { method: 'POST', body }),
  // Settle any paid-but-unconfirmed order first (tab closed after paying, webhook
  // missed), so a returning buyer sees the plan they paid for. Once per page load.
  me: async () => {
    if (authToken())
      settling ||= call('/checkout/reconcile', { method: 'POST' })
        .then((r) => r?.settled?.length && refreshCredits())
        .catch(() => null);
    await settling;
    return call('/me');
  },
  signedIn: () => !!authToken(),

  // add-ons & extra credits — validated and priced by the server (billing/checkout.py)
  addonStatus: () => call('/addons/status'),
  preview: (items) => call('/checkout/preview', { method: 'POST', body: { items } }),
  order: (items) => call('/checkout/orders', { method: 'POST', body: { items } }),
  creditsPreview: (credits) => call('/checkout/credits/preview', { method: 'POST', body: { credits } }),
  creditsOrder: (credits) => call('/checkout/credits', { method: 'POST', body: { credits } }),
  // a month of Starter or Pro (INR, monthly) — plans the book marks `buy_online`
  planPreview: (planId) => call('/checkout/plan/preview', { method: 'POST', body: { plan_id: planId, interval: 'month' } }),
  planOrder: (planId) => call('/checkout/plan', { method: 'POST', body: { plan_id: planId, interval: 'month' } }),
  // ORION on its own, by the month or year: what this account can buy now, and an order for it
  orionOffers: () => call('/orion'),
  orionOrder: (planId, interval) => call('/checkout/orion', { method: 'POST', body: { plan_id: planId, interval } }),
  verify: (body) => call('/checkout/verify', { method: 'POST', body }),
  reconcile: () => call('/checkout/reconcile', { method: 'POST' }),
  myAddons: () => call('/me/addons'),
  myOrders: () => call('/me/orders'),
  myUsage: () => call('/me/usage'),
  myEvents: () => call('/me/billing-events?limit=30'),
  cancelAddon: (id) => call(`/me/addons/${id}/cancel`, { method: 'POST' }),
  resumeAddon: (id) => call(`/me/addons/${id}/resume`, { method: 'POST' }),
  setQuantity: (id, quantity) => call(`/me/addons/${id}/quantity`, { method: 'POST', body: { quantity } }),
  renew: (id) => call(`/me/addons/${id}/renew`, { method: 'POST' }),
};

// ── Razorpay Checkout ──
// checkout.js is loaded only when someone pays. Success here means the server
// verified the payment (signature + provider fetch) — never the widget alone.
let rzLoading = null;
function loadRazorpay() {
  if (typeof window !== 'undefined' && window.Razorpay) return Promise.resolve(window.Razorpay);
  rzLoading ||= new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = 'https://checkout.razorpay.com/v1/checkout.js';
    el.async = true;
    el.onload = () => resolve(window.Razorpay);
    el.onerror = () => {
      rzLoading = null;
      el.remove();
      reject(new ApiError(0, 'CHECKOUT_UNAVAILABLE', 'Couldn’t load the payment window. Check your connection and try again.'));
    };
    document.head.appendChild(el);
  });
  return rzLoading;
}

// The logo in Checkout's header. Passed as a data URL: Checkout runs on https and
// can't load an image from http://localhost, and this works on every host.
let logoLoading = null;
function brandLogo() {
  logoLoading ||= fetch('/checkout-logo.png')
    .then((r) => (r.ok ? r.blob() : null))
    .then(
      (b) =>
        b &&
        new Promise((resolve) => {
          const fr = new FileReader();
          fr.onload = () => resolve(fr.result);
          fr.onerror = () => resolve(undefined);
          fr.readAsDataURL(b);
        }),
    )
    .catch(() => undefined);
  return logoLoading;
}

// UPI first, then everything else the account has switched on (Dashboard → Payment methods).
const DISPLAY = {
  blocks: { upi: { name: 'Pay using UPI', instruments: [{ method: 'upi' }] } },
  sequence: ['block.upi'],
  preferences: { show_default_blocks: true },
};

/** Open Checkout for a server-created order; resolves with the verified order. */
export async function payOrder(order, prefill = {}) {
  const [Razorpay, image] = await Promise.all([loadRazorpay(), brandLogo()]);
  return new Promise((resolve, reject) => {
    let lastError = null;
    const rz = new Razorpay({
      key: order.key_id,
      order_id: order.provider_order_id,
      amount: order.amount_paise,
      currency: 'INR',
      name: 'AakaarIO',
      description: order.description,
      image: image || undefined,
      config: { display: DISPLAY },
      prefill,
      theme: { color: '#ff6b00' },
      handler: async (resp) => {
        try {
          resolve(await pricingApi.verify({ order_id: order.id, ...resp }));
          refreshCredits();
        } catch (e) {
          reject(e);
        }
      },
      modal: {
        // Checkout can close (or show its own error screen) after the money was
        // taken, without calling `handler`. Ask the server to settle the order
        // from Razorpay's record before telling the user nothing was charged.
        ondismiss: async () => {
          try {
            const { settled } = await pricingApi.reconcile();
            const paid = settled?.find((o) => o.id === order.id);
            if (paid) {
              refreshCredits();
              return resolve(paid);
            }
          } catch {
            /* fall through to the dismissal message */
          }
          reject(new ApiError(0, 'DISMISSED', lastError ? `Payment didn’t go through: ${lastError}` : 'Payment window closed — nothing was charged.'));
        },
      },
    });
    rz.on('payment.failed', (r) => {
      lastError = r?.error?.description || 'the payment failed';
    });
    rz.open();
  });
}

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
