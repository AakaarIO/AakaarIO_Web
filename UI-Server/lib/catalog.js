'use client';

// lib/catalog.js — the Templates & Gallery catalog API (API-Server/app/catalog).
// Browsing is public; favorites, usage events and "recent" need a sign-in.

import { ApiError, authToken } from './sitehost';

const BASE = '/api/v1/app/catalog';

function apiBase() {
  return (process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000').replace(/\/$/, '');
}

async function call(path, { method = 'GET', body, auth = false, signal } = {}) {
  const token = authToken();
  if (auth && !token) throw new ApiError(401, 'SIGNED_OUT', 'Sign in to save and track your templates.');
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
    throw new ApiError(0, 'OFFLINE', 'Can’t reach the API server. Make sure it’s running.');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty */
  }
  if (!res.ok) {
    if (res.status === 401) throw new ApiError(401, 'SIGNED_OUT', 'Sign in to save and track your templates.');
    if (res.status === 404 && !data?.error) throw new ApiError(404, 'NOT_INSTALLED', 'The catalog isn’t on this API server yet — restart the API server to load it.');
    throw new ApiError(res.status, data?.error?.code || `HTTP_${res.status}`, data?.error?.message || (typeof data?.detail === 'string' ? data.detail : `The server answered ${res.status}.`));
  }
  if (data === null) throw new ApiError(res.status, 'BAD_RESPONSE', 'The catalog answered with an empty response — try again.');
  return data;
}

const qs = (params) => {
  const p = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') p.set(k, v);
  });
  return p.toString();
};

export const catalog = {
  facets: () => call('/facets'),
  templates: (params, signal) => call(`/templates?${qs(params)}`, { signal }),
  template: (id) => call(`/templates/${encodeURIComponent(id)}`),
  assets: (params, signal) => call(`/assets?${qs(params)}`, { signal }),
  asset: (id) => call(`/assets/${encodeURIComponent(id)}`),
  favorites: () => call('/favorites', { auth: true }),
  save: (kind, id, collection = '') => call('/favorites', { method: 'POST', body: { kind, id, collection }, auth: true }),
  unsave: (kind, id) => call(`/favorites/${kind}/${encodeURIComponent(id)}`, { method: 'DELETE', auth: true }),
  recent: (kind) => call(`/recent?kind=${kind}`, { auth: true }),
  /** Usage events are best-effort: never block the action on them. */
  track: (kind, id, action) => (authToken() ? call('/events', { method: 'POST', body: { kind, id, action }, auth: true }).catch(() => null) : Promise.resolve(null)),
  signedIn: () => !!authToken(),
};
