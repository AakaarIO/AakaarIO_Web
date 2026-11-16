// Recent descriptions, kept in this browser (localStorage) so people can
// reuse something they asked for before. Nothing here is sent anywhere.
// Each account has its own list (lib/account.js), so a shared browser never
// shows one person's prompts to another.

import { accountKey, dropUnscoped } from '@/lib/account';

const BASE = 'aakaario:prompt-history';
const LIMIT = 25;
const key = () => accountKey(BASE);

function read() {
  try {
    dropUnscoped(BASE); // pre-account list: owner unknown
    const raw = window.localStorage.getItem(key());
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function write(list) {
  try {
    window.localStorage.setItem(key(), JSON.stringify(list));
  } catch {
    /* storage full or blocked — history is a convenience, so ignore */
  }
}

export function loadHistory() {
  if (typeof window === 'undefined') return [];
  return read();
}

// Adds an entry to the top. The same description + mode moves to the top
// instead of appearing twice.
export function addToHistory({ prompt, mode, template, niche }) {
  const text = prompt.trim();
  if (!text) return read();
  const rest = read().filter((h) => !(h.prompt === text && h.mode === mode));
  const entry = {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    prompt: text,
    mode,
    template: template || null,
    niche: niche || null,
    createdAt: Date.now(),
  };
  const next = [entry, ...rest].slice(0, LIMIT);
  write(next);
  return next;
}

export function removeFromHistory(id) {
  const next = read().filter((h) => h.id !== id);
  write(next);
  return next;
}

export function clearHistory() {
  write([]);
  return [];
}

export function timeAgo(ts, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return 'yesterday';
  if (d < 7) return `${d} days ago`;
  return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
