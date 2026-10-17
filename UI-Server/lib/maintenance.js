'use client';

// lib/maintenance.js — the Maintenance IO API client (API-Server/app/maintenance).
// UI components call these; nothing here renders. Errors are ApiError with a
// stable `code` (SIGNED_OUT, OFFLINE, NOT_INSTALLED, FORBIDDEN, …) so the UI
// can show the right state — including "your role can't do that".

import { ApiError, authToken } from './sitehost';

export { ApiError };

const BASE = '/api/v1/app/maintenance';

function apiBase() {
  return (process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000').replace(/\/$/, '');
}

async function call(path, { method = 'GET', body, signal } = {}) {
  const token = authToken();
  if (!token) throw new ApiError(401, 'SIGNED_OUT', 'Sign in to use Maintenance IO.');
  let res;
  try {
    res = await fetch(`${apiBase()}${BASE}${path}`, {
      method,
      signal,
      headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError(0, 'OFFLINE', 'Can’t reach the API server. Make sure it’s running.');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty body (204) */
  }
  if (!res.ok) {
    if (res.status === 401) throw new ApiError(401, 'SIGNED_OUT', 'Your sign-in has expired. Sign in again.');
    if (res.status === 404 && !data?.error) throw new ApiError(404, 'NOT_INSTALLED', 'Maintenance IO isn’t available on this API server yet — restart the API server to load it.');
    const err = data?.error;
    const detail = Array.isArray(data?.detail) ? data.detail.map((d) => d.msg).join('; ') : data?.detail;
    throw new ApiError(res.status, err?.code || `HTTP_${res.status}`, err?.message || detail || `The server answered ${res.status}.`);
  }
  return data;
}

const P = (id) => `/projects/${encodeURIComponent(id)}`;

// An API server that hasn't been restarted since an update may answer without
// newer fields — fill them with honest empty values instead of crashing.
function withInfraDefaults(d) {
  return {
    usage: null,
    cost: null,
    hosting: d?.usage ? 'deployer' : 'external',
    measured: { checks_30d: 0, uptime_pct_30d: null, avg_ms_30d: null, p95_ms_30d: null },
    bills: { items: [], this_month_usd: 0, last_month_usd: 0, label: 'billed — entered by you from your provider’s invoices' },
    rates: {},
    ...d,
  };
}

export const mio = {
  registry: () => call('/registry'),
  portfolio: () => call('/portfolio'),
  deployable: () => call('/deployable'),
  createProject: (body) => call('/projects', { method: 'POST', body }),
  connectDeployed: (siteProjectId) => call('/projects/connect-deployed', { method: 'POST', body: { site_project_id: siteProjectId } }),
  project: (id) => call(P(id)),
  updateProject: (id, body) => call(P(id), { method: 'PATCH', body }),
  deleteProject: (id) => call(P(id), { method: 'DELETE' }),
  setMonitoring: (id, active) => call(`${P(id)}/monitoring`, { method: 'POST', body: { active } }),
  overview: (id, range = '24h', signal) => call(`${P(id)}/overview?range=${range}`, { signal }),
  verify: (id) => call(`${P(id)}/verify`, { method: 'POST' }),
  snippet: (id) => call(`${P(id)}/snippet`),
  members: (id) => call(`${P(id)}/members`),
  setMember: (id, email, role) => call(`${P(id)}/members`, { method: 'POST', body: { email, role } }),
  removeMember: (id, memberId) => call(`${P(id)}/members/${memberId}`, { method: 'DELETE' }),
  components: (id) => call(`${P(id)}/components`),
  addComponent: (id, body) => call(`${P(id)}/components`, { method: 'POST', body }),
  updateComponent: (id, cid, body) => call(`${P(id)}/components/${cid}`, { method: 'PATCH', body }),
  removeComponent: (id, cid) => call(`${P(id)}/components/${cid}`, { method: 'DELETE' }),
  runComponent: (id, cid) => call(`${P(id)}/components/${cid}/run`, { method: 'POST' }),
  acceptContent: (id, cid) => call(`${P(id)}/components/${cid}/accept-content`, { method: 'POST' }),
  checks: (id, cid, limit = 30) => call(`${P(id)}/components/${cid}/checks?limit=${limit}`),
  incidents: (id, { status, severity } = {}) => call(`${P(id)}/incidents?${new URLSearchParams({ ...(status ? { status } : {}), ...(severity ? { severity } : {}) })}`),
  incident: (id, iid) => call(`${P(id)}/incidents/${iid}`),
  updateIncident: (id, iid, body) => call(`${P(id)}/incidents/${iid}`, { method: 'PATCH', body }),
  diagnose: (id, iid) => call(`${P(id)}/incidents/${iid}/diagnose`, { method: 'POST' }),
  verifyIncident: (id, iid) => call(`${P(id)}/incidents/${iid}/verify`, { method: 'POST' }),
  repairs: (id, status) => call(`${P(id)}/repairs${status ? `?status=${status}` : ''}`),
  proposeRepair: (id, body) => call(`${P(id)}/repairs`, { method: 'POST', body }),
  approve: (id, rid) => call(`${P(id)}/repairs/${rid}/approve`, { method: 'POST' }),
  reject: (id, rid, reason = '') => call(`${P(id)}/repairs/${rid}/reject`, { method: 'POST', body: { reason } }),
  execute: (id, rid) => call(`${P(id)}/repairs/${rid}/execute`, { method: 'POST' }),
  markDone: (id, rid) => call(`${P(id)}/repairs/${rid}/done`, { method: 'POST' }),
  channels: (id) => call(`${P(id)}/channels`),
  addChannel: (id, body) => call(`${P(id)}/channels`, { method: 'POST', body }),
  updateChannel: (id, chid, body) => call(`${P(id)}/channels/${chid}`, { method: 'PATCH', body }),
  removeChannel: (id, chid) => call(`${P(id)}/channels/${chid}`, { method: 'DELETE' }),
  testChannel: (id, chid) => call(`${P(id)}/channels/${chid}/test`, { method: 'POST' }),
  deliveries: (id) => call(`${P(id)}/deliveries`),
  activity: (id, limit = 100) => call(`${P(id)}/activity?limit=${limit}`),
  usage: async (id, range = '24h') => ({ provider_billed: [], ...(await call(`${P(id)}/usage?range=${range}`)) }),
  setBudgets: (id, body) => call(`${P(id)}/budgets`, { method: 'PUT', body }),
  analyze: (id) => call(`${P(id)}/analyze`, { method: 'POST' }),
  analysis: (id) => call(`${P(id)}/analysis`),
  applyRecommendations: (id, keys) => call(`${P(id)}/analysis/apply`, { method: 'POST', body: { keys } }),
  dashboard: (id) => call(`${P(id)}/dashboard`),
  saveDashboard: (id, layout) => call(`${P(id)}/dashboard`, { method: 'PUT', body: { layout } }),
  infrastructure: async (id) => withInfraDefaults(await call(`${P(id)}/infrastructure`)),
  setCostRates: (id, body) => call(`${P(id)}/cost-rates`, { method: 'PUT', body }),
  addBill: (id, body) => call(`${P(id)}/bills`, { method: 'POST', body }),
  removeBill: (id, billId) => call(`${P(id)}/bills/${billId}`, { method: 'DELETE' }),
  report: (id, period = 'week') => call(`${P(id)}/report?period=${period}`),
  sendReport: (id, period = 'week') => call(`${P(id)}/report/send?period=${period}`, { method: 'POST' }),
  setReportPrefs: (id, weekly) => call(`${P(id)}/report-prefs`, { method: 'PUT', body: { weekly } }),
  integrations: (id) => call(`${P(id)}/integrations`),
  agents: () => call('/agents'),
  handoff: (id, iid) => call(`${P(id)}/incidents/${iid}/handoff`, { method: 'POST' }),
  tasks: (id) => call(`${P(id)}/tasks`),
  task: (id, tid) => call(`${P(id)}/tasks/${tid}`),
  approveApproach: (id, tid) => call(`${P(id)}/tasks/${tid}/approve-approach`, { method: 'POST' }),
  rejectApproach: (id, tid, reason = '') => call(`${P(id)}/tasks/${tid}/reject-approach`, { method: 'POST', body: { reason } }),
  publishTask: (id, tid) => call(`${P(id)}/tasks/${tid}/publish`, { method: 'POST' }),
  declineTask: (id, tid) => call(`${P(id)}/tasks/${tid}/decline`, { method: 'POST' }),
  cancelTask: (id, tid) => call(`${P(id)}/tasks/${tid}/cancel`, { method: 'POST' }),
  // SEO (API-Server/app/maintenance/seo.py)
  seo: (id) => call(`${P(id)}/seo`),
  seoConfig: (id, body) => call(`${P(id)}/seo/config`, { method: 'PUT', body }),
  seoRun: (id) => call(`${P(id)}/seo/audits`, { method: 'POST' }),
  seoAudits: (id, limit = 30) => call(`${P(id)}/seo/audits?limit=${limit}`),
  seoAudit: (id, aid) => call(`${P(id)}/seo/audits/${aid}`),
  seoFindings: (id, params = {}) => call(`${P(id)}/seo/findings?${new URLSearchParams(Object.entries(params).filter(([, v]) => v))}`),
  seoAct: (id, fid, body) => call(`${P(id)}/seo/findings/${fid}`, { method: 'PATCH', body }),
  seoSendToBolt: (id, fid) => call(`${P(id)}/seo/findings/${fid}/send-to-bolt`, { method: 'POST' }),
  seoAddSchedule: (id, body) => call(`${P(id)}/seo/schedules`, { method: 'POST', body }),
  seoEditSchedule: (id, sid, body) => call(`${P(id)}/seo/schedules/${sid}`, { method: 'PATCH', body }),
  seoDeleteSchedule: (id, sid) => call(`${P(id)}/seo/schedules/${sid}`, { method: 'DELETE' }),
  seoTimezones: () => call('/seo/timezones'),
  inbox: () => call('/notifications'),
  markRead: (ids = []) => call('/notifications/read', { method: 'POST', body: { ids } }),
};

// What a role may do — mirrors app/maintenance/service.py PERMS. Only used to
// hide or explain controls; the server enforces every one of them.
const RANK = { viewer: 0, developer: 1, admin: 2, owner: 3 };
const NEEDS = {
  manage_components: 'developer', propose_repair: 'developer', read_logs: 'developer',
  approve_repair: 'admin', connect_integrations: 'admin', change_policies: 'admin', manage_members: 'admin', delete_project: 'owner',
};
export const can = (role, perm) => (RANK[role] ?? -1) >= RANK[NEEDS[perm]];
export const needs = (perm) => NEEDS[perm];

export const HEALTH = {
  healthy: { label: 'Healthy', tone: 'ok' },
  warning: { label: 'Warning', tone: 'warn' },
  critical: { label: 'Critical', tone: 'bad' },
  paused: { label: 'Monitoring paused', tone: 'muted' },
  not_connected: { label: 'Not connected', tone: 'muted' },
};

export const INCIDENT_STATUS = {
  open: 'Open', investigating: 'Investigating', awaiting_approval: 'Awaiting approval', fix_in_progress: 'Fix in progress',
  verifying: 'Verifying', resolved: 'Resolved', reopened: 'Reopened',
};
