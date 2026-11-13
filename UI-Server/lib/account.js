'use client';

// lib/account.js
//
// Which account this browser is signed in as, for keeping per-account data
// apart in localStorage (prompt history, saved templates). Two people who
// share a browser must never see each other's lists.
//
// The id is read from the sign-in token's payload without checking its
// signature: it only names a storage drawer. Nothing is trusted or sent on
// the strength of it; the API checks the token on every request.

const GUEST = 'guest';

function decodePayload(token) {
  try {
    const part = String(token).split('.')[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    return JSON.parse(atob(b64));
  } catch {
    return null;
  }
}

/** The signed-in account's id, or 'guest'. */
export function accountId() {
  try {
    const token = localStorage.getItem('authToken');
    const uid = token && decodePayload(token)?.uid;
    return typeof uid === 'string' && /^[\w-]{1,64}$/.test(uid) ? uid : GUEST;
  } catch {
    return GUEST;
  }
}

/** A localStorage key that belongs to the current account. */
export function accountKey(base) {
  return `${base}:${accountId()}`;
}

/**
 * Data saved before keys were per account has no known owner. It is removed
 * rather than handed to whoever signs in next, so one person's prompts never
 * show up in another person's account.
 */
export function dropUnscoped(...keys) {
  try {
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* storage blocked: nothing to remove */
  }
}
