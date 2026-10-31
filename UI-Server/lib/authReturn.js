// lib/authReturn.js
//
// Where to send someone after they sign in. A page that sends users to
// /login can add ?next=/editor; the login page remembers it (sessionStorage,
// so it survives the round-trip to Google), and whichever sign-in finishes —
// email or Google — goes there instead of the default.
//
// Only same-site paths are accepted ("/editor", not "//evil.com" or
// "https://…"), so a crafted link can't turn sign-in into a redirect to
// another site.

const KEY = 'aakaario:after-login';

export function safeNext(value) {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if (!v.startsWith('/') || v.startsWith('//') || v.includes('\\') || /[\u0000-\u001f]/.test(v)) return null;
  return v;
}

// Remember ?next=… from the current URL (call on the login page).
export function rememberNext() {
  try {
    const next = safeNext(new URLSearchParams(window.location.search).get('next'));
    if (next) sessionStorage.setItem(KEY, next);
  } catch {
    /* storage blocked — the default destination is used */
  }
}

// Remember a destination directly (a page that starts Google sign-in itself).
export function setNext(path) {
  try {
    const next = safeNext(path);
    if (next) sessionStorage.setItem(KEY, next);
  } catch {
    /* storage blocked — the default destination is used */
  }
}

// Read (and clear) the remembered destination.
export function takeNext(fallback) {
  try {
    const next = safeNext(sessionStorage.getItem(KEY));
    sessionStorage.removeItem(KEY);
    return next || fallback;
  } catch {
    return fallback;
  }
}
