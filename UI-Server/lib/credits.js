'use client';

// lib/credits.js — the credit engine API (API-Server/app/ace). Balances, usage,
// estimates and receipts all come from the server; nothing here computes a
// charge — the browser only displays what ACE measured.

import { ApiError, authToken } from './sitehost';

function apiBase() {
  return (process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000').replace(/\/$/, '');
}

async function call(path, { method = 'GET', body, signal } = {}) {
  const token = authToken();
  let res;
  try {
    res = await fetch(`${apiBase()}/api/v1/app${path}`, {
      method,
      signal,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new ApiError(0, 'OFFLINE', 'Can’t reach the credits service. Check your connection and try again.');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty */
  }
  if (!res.ok) {
    if (res.status === 401) throw new ApiError(401, 'SIGNED_OUT', 'Sign in to see your credits.');
    if (res.status === 429) throw new ApiError(429, 'RATE_LIMITED', 'Too many requests — please wait a minute and try again.');
    const detail = Array.isArray(data?.detail) ? data.detail.map((d) => d.msg).join('; ') : data?.detail;
    const err = new ApiError(res.status, data?.code || data?.error?.code || `HTTP_${res.status}`, detail || data?.error?.message || `The server answered ${res.status}.`);
    err.body = data;
    throw err;
  }
  return data;
}

export const creditsApi = {
  wallet: () => call('/credits/wallet'),
  summary: () => call('/credits/summary'),
  usage: (days = 30) => call(`/credits/usage?days=${days}`),
  ledger: (limit = 30, beforeId) => call(`/credits/ledger?limit=${limit}${beforeId ? `&before_id=${beforeId}` : ''}`),
  tasks: (limit = 20) => call(`/credits/tasks?limit=${limit}`),
  task: (id) => call(`/credits/tasks/${encodeURIComponent(id)}`),
  cancel: (id) => call(`/credits/tasks/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
  approveBudget: (id, credits) => call(`/credits/tasks/${encodeURIComponent(id)}/approve-budget`, { method: 'POST', body: { credits } }),
  estimate: (action, prompt, contextTokens = 0, signal) =>
    call('/credits/estimate', { method: 'POST', body: { action, prompt, context_tokens: contextTokens }, signal }),
};

export const adminCreditsApi = {
  priceBooks: () => call('/admin/credits/price-books'),
  publishPrice: (body) => call('/admin/credits/price-books', { method: 'POST', body }),
  setPriceStatus: (id, status) => call(`/admin/credits/price-books/${id}`, { method: 'PATCH', body: { status } }),
  publishFx: (body) => call('/admin/credits/fx', { method: 'POST', body }),
  createPolicy: (body) => call('/admin/credits/policies', { method: 'POST', body }),
  approvePolicy: (version, reason) => call(`/admin/credits/policies/${encodeURIComponent(version)}/approve`, { method: 'POST', body: { reason } }),
  adjust: (body) => call('/admin/credits/adjustments', { method: 'POST', body }),
  refund: (taskId, body) => call(`/admin/credits/tasks/${encodeURIComponent(taskId)}/refund`, { method: 'POST', body }),
  wallet: (ownerId) => call(`/admin/credits/wallets/${encodeURIComponent(ownerId)}`),
  tasks: (params = '') => call(`/admin/credits/tasks${params}`),
  task: (id) => call(`/admin/credits/tasks/${encodeURIComponent(id)}`),
  reconciliation: () => call('/admin/credits/reconciliation'),
  metrics: (days = 30) => call(`/admin/credits/metrics?days=${days}`),
};

export const TYPE_LABEL = {
  GRANT: 'Credits added',
  TOPUP: 'Top-up',
  RESERVE: 'Reserved',
  CAPTURE: 'Used',
  USAGE: 'Used',
  RELEASE: 'Released',
  REFUND: 'Refunded',
  REVERSAL: 'Reversed',
  ADJUSTMENT: 'Adjustment',
  EXPIRY: 'Expired',
};

export const ACTION_LABEL = {
  'design.arix': 'Arix edit',
  'design.arix_page': 'Arix page build',
  'design.generate': 'Canvas chat',
  'design.generate_ui': 'Canvas generation',
  'design.generate_ui_jsx': 'JSX generation',
  'design.generate_ui_stream': 'JSX generation (stream)',
  'backend.generate': 'Backend generation',
  generate_full: 'Full-stack generation',
  'blueprint.generate': 'Blueprint',
  'blueprint.followups': 'Blueprint follow-ups',
  'agents.blueprint': 'Blueprint agent',
  'agents.pipeline': 'Agent pipeline',
  'boss.run': 'Bolt build',
};
