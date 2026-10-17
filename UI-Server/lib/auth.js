// lib/auth.js
// The one place the UI stores the session and talks to the API with it.
//
//   setSession(loginResponse)   after /auth/login or /auth/signup
//   apiFetch(path, options)     adds the Bearer token; 401 -> back to /login,
//                               402 -> PaymentRequiredError (credits/premium),
//                               429 -> RateLimitError
//   getSession() / clearSession() / authProtocols()
//
// The token stays in localStorage under 'authToken' (every existing page
// reads that key). Profile fields that drive UI decisions — plan, isAdmin —
// are only hints: the API re-checks them on every request.

import { API_BASE } from './api';

const TOKEN_KEY = 'authToken';
const PROFILE_KEY = 'aakaario:profile';

export class ApiError extends Error {
  constructor(status, message, body) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}
export class PaymentRequiredError extends ApiError {}
export class RateLimitError extends ApiError {}

const storage = () => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
};

export function getToken() {
  return storage()?.getItem(TOKEN_KEY) || null;
}

export function getSession() {
  const token = getToken();
  if (!token) return null;
  try {
    return { token, ...(JSON.parse(storage()?.getItem(PROFILE_KEY) || '{}')) };
  } catch {
    return { token };
  }
}

export function setSession(data) {
  const s = storage();
  if (!s || !data?.token) return;
  s.setItem(TOKEN_KEY, data.token);
  const { token, ...profile } = data;
  s.setItem(PROFILE_KEY, JSON.stringify({
    uid: profile.uid, email: profile.email, fullname: profile.fullname,
    plan: profile.plan || 'trial', isAdmin: !!profile.isAdmin, emailVerified: !!profile.emailVerified,
  }));
  window.dispatchEvent(new Event('aakaario:session'));
}

export function clearSession() {
  const s = storage();
  s?.removeItem(TOKEN_KEY);
  s?.removeItem(PROFILE_KEY);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('aakaario:session'));
}

// Any ORION plan (trial, Basic, Pro) opens the CRM; "premium" is the retired name for Pro.
const CRM_PLANS = new Set(['orion_trial', 'orion_basic', 'orion_pro', 'premium']);
export const isPremium = (session = getSession()) => CRM_PLANS.has(session?.plan) || !!session?.isAdmin;
/** A user who has picked an ORION plan (paid, or selected and awaiting payment). */
export const hasChosenPlan = (plan) => CRM_PLANS.has(plan);

/** FastAPI errors: {detail: "..."} | {detail: [{msg}]} | {error} | {message} | {statusText}. */
export function describeError(status, body) {
  const d = body?.detail;
  if (typeof d === 'string') return d;
  if (Array.isArray(d)) {
    const msgs = d.map((x) => String(x?.msg || '').replace(/^Value error, /, '')).filter(Boolean);
    if (msgs.length) return msgs.join(' · ');
  }
  return body?.error || body?.message || body?.statusText || `Request failed (${status})`;
}

/** WebSocket subprotocols carrying the token (never put it in the URL). */
export function authProtocols() {
  const token = getToken();
  return token ? ['aakaario.v1', `bearer.${token}`] : ['aakaario.v1'];
}

export function loginRedirect() {
  if (typeof window === 'undefined') return;
  const next = encodeURIComponent(window.location.pathname + window.location.search);
  window.location.assign(`/login?next=${next}`);
}

export async function apiFetch(path, { method = 'GET', body, headers = {}, form, signal, redirectOn401 = true } = {}) {
  const token = getToken();
  const finalHeaders = { Accept: 'application/json', ...headers };
  if (token) finalHeaders.Authorization = `Bearer ${token}`;
  let payload;
  if (form) {
    payload = form; // FormData: the browser sets the multipart boundary
  } else if (body !== undefined) {
    finalHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(path.startsWith('http') ? path : `${API_BASE}${path}`, { method, headers: finalHeaders, body: payload, signal });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new ApiError(0, 'We couldn’t reach the server. Check your connection and try again.');
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (res.ok) return data;

  if (res.status === 401 && token && redirectOn401) {
    clearSession();
    loginRedirect();
  }
  const message = describeError(res.status, data);
  if (res.status === 402) throw new PaymentRequiredError(402, message, data);
  if (res.status === 429) throw new RateLimitError(429, message || 'Too many requests — please wait a moment.', data);
  throw new ApiError(res.status, message, data);
}
