'use client';

// lib/sitehost.js — the browser side of the Site Host engine (API-Server/app/sitehost).
//
//   api.*            authenticated calls to /api/v1/app/sitehost
//   readFolder()     files picked with <input webkitdirectory> → {path: text | {b64}}
//   setDraft/takeDraft   hand files from Canvas.io / Code to Deployer.io
//
// Everything here reports what the server says. Nothing is simulated: a
// deployment's status, stage, logs and URL all come from the engine.

const BASE = '/api/v1/app/sitehost';
const DRAFT_KEY = 'aakaar:sitehost-draft';

export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra; // any other fields of the server's error (e.g. a domain takeover record)
  }
}

function apiBase() {
  return (process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000').replace(/\/$/, '');
}

export function authToken() {
  try {
    return localStorage.getItem('authToken');
  } catch {
    return null;
  }
}

async function call(path, { method = 'GET', body, signal } = {}) {
  const token = authToken();
  if (!token) throw new ApiError(401, 'SIGNED_OUT', 'Sign in to deploy.');
  let res;
  try {
    res = await fetch(`${apiBase()}${BASE}${path}`, {
      method,
      signal,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError(0, 'OFFLINE', 'Can’t reach the deployment server. Make sure the API server is running.');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty or non-JSON body */
  }
  if (!res.ok) {
    if (res.status === 401) throw new ApiError(401, 'SIGNED_OUT', 'Your sign-in has expired. Sign in again to deploy.');
    if (res.status === 404 && !data?.error) throw new ApiError(404, 'NOT_INSTALLED', 'The deployment engine isn’t available on this API server yet. Restart the API server.');
    const err = data?.error;
    const detail = Array.isArray(data?.detail) ? 'Some of the request was invalid.' : data?.detail;
    const { code: _c, message: _m, ...extra } = err || {};
    throw new ApiError(res.status, err?.code || `HTTP_${res.status}`, err?.message || detail || `The server answered ${res.status}.`, extra);
  }
  return data;
}

export const api = {
  capabilities: (signal) => call('/capabilities', { signal }),
  projects: (signal) => call('/projects', { signal }),
  targets: (projectId, signal) => call(`/projects/${encodeURIComponent(projectId)}/targets`, { signal }),
  history: (projectId, signal) => call(`/projects/${encodeURIComponent(projectId)}/deployments?limit=30`, { signal }),
  deployment: (id, signal) => call(`/deployments/${id}`, { signal }),
  logs: (id, after = 0, signal) => call(`/deployments/${id}/logs?after=${after}&limit=500`, { signal }),
  analyze: (files, signal) => call('/analyze', { method: 'POST', body: { files }, signal }),
  deploy: (body) => call('/deployments', { method: 'POST', body }),
  cancel: (id) => call(`/deployments/${id}/cancel`, { method: 'POST' }),
  rollback: (id) => call(`/deployments/${id}/rollback`, { method: 'POST' }),
  // custom domains
  domains: (projectId, signal) => call(`/projects/${encodeURIComponent(projectId)}/domains`, { signal }),
  addDomain: (projectId, hostname, env = 'production') => call(`/projects/${encodeURIComponent(projectId)}/domains`, { method: 'POST', body: { hostname, env } }),
  checkDomain: (id) => call(`/domains/${id}/check`, { method: 'POST' }),
  removeDomain: (id) => call(`/domains/${id}`, { method: 'DELETE' }),
  searchDomains: (q, signal) => call(`/domains/search?q=${encodeURIComponent(q)}`, { signal }),
  autoDns: (id, accountId, replace = false) => call(`/domains/${id}/auto-dns`, { method: 'POST', body: { account_id: accountId, replace } }),
  // project configuration
  settings: (projectId) => call(`/projects/${encodeURIComponent(projectId)}/settings`),
  saveSettings: (projectId, body) => call(`/projects/${encodeURIComponent(projectId)}/settings`, { method: 'PUT', body }),
  envVars: (projectId) => call(`/projects/${encodeURIComponent(projectId)}/env`),
  setEnvVar: (projectId, body) => call(`/projects/${encodeURIComponent(projectId)}/env`, { method: 'PUT', body }),
  deleteEnvVar: (projectId, id) => call(`/projects/${encodeURIComponent(projectId)}/env/${id}`, { method: 'DELETE' }),
  // connected accounts (Cloudflare, GitHub)
  providers: () => call('/providers'),
  addProvider: (body) => call('/providers', { method: 'POST', body }),
  removeProvider: (id) => call(`/providers/${id}`, { method: 'DELETE' }),
  // git
  gitLink: (projectId) => call(`/projects/${encodeURIComponent(projectId)}/git`),
  saveGitLink: (projectId, body) => call(`/projects/${encodeURIComponent(projectId)}/git`, { method: 'PUT', body }),
  removeGitLink: (projectId) => call(`/projects/${encodeURIComponent(projectId)}/git`, { method: 'DELETE' }),
  gitDeploy: (projectId, body) => call(`/projects/${encodeURIComponent(projectId)}/git/deploy`, { method: 'POST', body }),
  gitBranches: (repo, accountId) => call(`/git/branches?repo=${encodeURIComponent(repo)}${accountId ? `&account_id=${encodeURIComponent(accountId)}` : ''}`),
  // operations
  health: (projectId) => call(`/projects/${encodeURIComponent(projectId)}/health`),
  checkHealth: (projectId) => call(`/projects/${encodeURIComponent(projectId)}/health/check`, { method: 'POST' }),
  usage: () => call('/usage'),
  activity: (projectId) => call(`/projects/${encodeURIComponent(projectId)}/activity?limit=100`),
};

/** Full URL of an API path (for showing the GitHub webhook address). */
export function apiUrl(path) {
  return `${apiBase()}${path}`;
}

export const IN_PROGRESS = new Set(['QUEUED', 'BUILDING', 'VERIFYING', 'ROLLING_BACK']);

// ── reading a folder the user picked ─────────────────────────────────────────
const SKIP_DIRS = new Set(['node_modules', '.git', '.next', '.svelte-kit', '.turbo', '.cache', '__pycache__', '.venv', 'venv', '.idea', '.vscode']);
const TEXT_EXT = /\.(html?|css|m?js|cjs|jsx|tsx?|json|map|svg|txt|md|xml|webmanifest|ya?ml|toml|lock|csv|ico\.txt|vue|svelte|astro|py|cfg|ini|env\.example|gitignore|npmrc)$/i;
const SKIP_FILES = /(^|\/)(\.DS_Store|Thumbs\.db)$/;

function toBase64(buffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

// Shared by every import: entries are { path, size, text(), buffer() }.
// Strips one common top folder, skips dependency/cache folders and .env files,
// enforces the limits, and reads text files as text and the rest as base64.
async function collectFiles(entries, { maxFiles = 2000, maxBytes = 50 * 1024 * 1024 } = {}) {
  const all = entries.map((e) => ({ ...e, path: e.path.replace(/\\/g, '/').replace(/^\/+/, '') })).filter((e) => e.path && !e.path.endsWith('/') && !e.path.split('/').includes('__MACOSX') && !SKIP_FILES.test(e.path));
  const tops = new Set(all.map((e) => e.path.split('/')[0]));
  const strip = all.length > 0 && all.every((e) => e.path.includes('/')) && tops.size === 1;
  const root = strip ? [...tops][0] : '';
  const files = {};
  const skipped = { dirs: new Set(), envFiles: [] };
  let total = 0;
  for (const e of all) {
    let path = e.path;
    if (strip) path = path.slice(root.length + 1);
    const parts = path.split('/');
    const blocked = parts.slice(0, -1).find((p) => SKIP_DIRS.has(p));
    if (blocked) {
      skipped.dirs.add(blocked);
      continue;
    }
    if (SKIP_FILES.test(path) || parts.includes('__MACOSX')) continue;
    const name = parts[parts.length - 1].toLowerCase();
    if ((name === '.env' || name.startsWith('.env.')) && !/\.(example|sample|template)$/.test(name)) {
      skipped.envFiles.push(path); // never uploaded: these hold secrets
      continue;
    }
    if (Object.keys(files).length >= maxFiles) throw new Error(`That project has more than ${maxFiles} files (after skipping dependencies).`);
    total += e.size || 0;
    if (total > maxBytes) throw new Error(`That project is larger than ${Math.round(maxBytes / 1024 / 1024)} MB.`);
    files[path] = TEXT_EXT.test(path) || !/\.[a-z0-9]+$/i.test(path) ? await e.text() : { b64: toBase64(await e.buffer()) };
  }
  return { files, root, skipped: { dirs: [...skipped.dirs], envFiles: skipped.envFiles }, total };
}

/**
 * FileList (from <input webkitdirectory> or a multi-file pick) → { files, skipped, root }.
 * The top folder name is stripped, so a picked "my-site/index.html" becomes "index.html".
 * Dependency/cache folders are skipped (the build installs dependencies itself).
 */
export async function readFolder(fileList, limits) {
  const entries = Array.from(fileList || []).map((f) => ({ path: f.webkitRelativePath || f.name, size: f.size, text: () => f.text(), buffer: () => f.arrayBuffer() }));
  return collectFiles(entries, limits);
}

/** A .zip file → { files, skipped, root, total } (same rules as a folder). */
export async function readZip(file, limits) {
  if (!file) throw new Error('Choose a .zip file.');
  const { default: JSZip } = await import('jszip');
  let zip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new Error('That file isn’t a readable .zip archive.');
  }
  const entries = Object.values(zip.files)
    .filter((z) => !z.dir)
    .map((z) => ({ path: z.name, size: z._data?.uncompressedSize || 0, text: () => z.async('string'), buffer: () => z.async('arraybuffer') }));
  const out = await collectFiles(entries, limits);
  return { ...out, root: out.root || file.name.replace(/\.zip$/i, '') };
}

/**
 * A public GitHub repository → { files, skipped, root, total, repo }.
 * Accepts "owner/repo", "https://github.com/owner/repo", and
 * ".../tree/<branch>/<sub/folder>" links. Reads the file list from the GitHub
 * API and the contents from raw.githubusercontent.com (both allow browser
 * requests); private repositories aren't supported.
 */
export async function readGitHub(input, limits, { signal, onProgress } = {}) {
  const m = String(input || '')
    .trim()
    .replace(/\.git$/, '')
    .match(/^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\/tree\/([^/]+)(?:\/(.+?))?)?\/?$/);
  if (!m) throw new Error('Enter a GitHub repository like owner/repo or https://github.com/owner/repo.');
  const [, owner, repo, branchIn, subIn] = m;
  const gh = async (url) => {
    const res = await fetch(url, { signal, headers: { Accept: 'application/vnd.github+json' } });
    if (res.status === 404) throw new Error(`Couldn’t find ${owner}/${repo} on GitHub — check the name, and that the repository is public.`);
    if (res.status === 403 || res.status === 429) throw new Error('GitHub’s hourly limit for imports from this network was reached. Try again later, or download the repo as a .zip and import that.');
    if (!res.ok) throw new Error(`GitHub answered ${res.status}.`);
    return res.json();
  };
  const branch = branchIn || (await gh(`https://api.github.com/repos/${owner}/${repo}`)).default_branch;
  const tree = await gh(`https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
  const sub = (subIn || '').replace(/\/+$/, '');
  const blobs = tree.tree.filter((t) => t.type === 'blob' && (!sub || t.path.startsWith(`${sub}/`)));
  if (!blobs.length) throw new Error('That repository (or folder) has no files.');
  const rawUrl = (p) => `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${p.split('/').map(encodeURIComponent).join('/')}`;

  // Download only what the filter keeps, 8 at a time.
  const cache = new Map();
  let done = 0;
  const kept = blobs.filter((t) => !t.path.split('/').some((p) => SKIP_DIRS.has(p)));
  const get = (p) => {
    if (!cache.has(p))
      cache.set(
        p,
        fetch(rawUrl(p), { signal }).then((r) => {
          if (!r.ok) throw new Error(`Couldn’t download ${p} (${r.status}).`);
          onProgress?.(++done, kept.length);
          return r.arrayBuffer();
        }),
      );
    return cache.get(p);
  };
  const entries = blobs.map((t) => {
    const rel = sub ? t.path.slice(sub.length + 1) : t.path;
    return { path: `${repo}/${rel}`, size: t.size, text: () => get(t.path).then((b) => new TextDecoder().decode(b)), buffer: () => get(t.path) };
  });
  const cap = (limits?.maxFiles || 2000) + 1;
  for (let i = 0; i < Math.min(kept.length, cap); i += 8) await Promise.allSettled(kept.slice(i, i + 8).map((t) => get(t.path)));
  const out = await collectFiles(entries, limits);
  return { ...out, root: sub ? sub.split('/').pop() : repo, repo: `${owner}/${repo}${sub ? `/${sub}` : ''}@${branch}` };
}

// ── hand-off from Canvas.io / Code ───────────────────────────────────────────
// { source: 'canvas' | 'code', name, projectId, files, env? } — sessionStorage,
// so it lives only in this tab and is read once.
export function setDraft(draft) {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ ...draft, at: Date.now() }));
    return true;
  } catch {
    return false; // too large for session storage, or blocked
  }
}

export function takeDraft() {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    sessionStorage.removeItem(DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function formatBytes(n) {
  if (!n) return '0 KB';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function timeAgo(iso) {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
