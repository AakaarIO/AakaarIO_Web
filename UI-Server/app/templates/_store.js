'use client';

// What the Templates page remembers, in this browser: saved templates, what
// you used (and how often), your own templates, and template requests.
// Every read / write tolerates blocked storage (private windows etc.).

import { accountKey, dropUnscoped } from '@/lib/account';

// Per account (lib/account.js): a shared browser keeps each person's lists apart.
const KEYS = { saved: 'aakaario:template-saves', recent: 'aakaario:template-recent', mine: 'aakaario:template-mine', requests: 'aakaario:template-requests' };

function read(key, fallback) {
  try {
    dropUnscoped(KEYS[key]); // pre-account data: owner unknown
    const v = JSON.parse(localStorage.getItem(accountKey(KEYS[key])) || 'null');
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(accountKey(KEYS[key]), JSON.stringify(value));
  } catch {
    /* storage blocked — kept for this visit only */
  }
  return value;
}

export const store = {
  load: () => ({ saved: read('saved', []), recent: read('recent', {}), mine: read('mine', []), requests: read('requests', []) }),
  saveSaved: (ids) => write('saved', ids),
  /** Record a use: { id: { count, at } }. */
  used: (recent, id) => write('recent', { ...recent, [id]: { count: (recent[id]?.count || 0) + 1, at: Date.now() } }),
  saveMine: (list) => write('mine', list),
  saveRequests: (list) => write('requests', list),
};

/** A template made by the user (or imported) — same shape as the catalogue. */
export function normalise(raw, origin = 'mine') {
  const s = (v, n) => String(v ?? '').trim().slice(0, n);
  const list = (v, n) => (Array.isArray(v) ? v : String(v || '').split(','))
    .map((x) => s(x, 40))
    .filter(Boolean)
    .slice(0, n);
  const name = s(raw?.name, 60);
  const prompt = s(raw?.prompt, 2000);
  if (!name || prompt.split(/\s+/).length < 4) return null;
  return {
    id: s(raw.id, 60) || `mine-${Date.now().toString(36)}`,
    name, prompt, origin,
    desc: s(raw.desc, 160) || prompt.slice(0, 120),
    category: s(raw.category, 40) || 'SaaS Applications',
    stack: list(raw.stack, 8),
    pages: list(raw.pages, 12),
    features: list(raw.features, 10),
    preview: s(raw.preview, 20) || 'dashboard',
    tone: raw.tone === 'light' ? 'light' : 'dark',
    badge: null,
    added: Date.now(),
  };
}
