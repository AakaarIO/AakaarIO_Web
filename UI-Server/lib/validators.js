// lib/validators.js — plain-words form checks. Each returns a message, or
// null when the value is fine. Combine with rules(a, b, …).

const text = (v) => (v == null ? '' : String(v)).trim();

export const required = (what) => (v) => (text(v) ? null : `Please enter ${what}.`);
export const email = (v) =>
  !text(v) || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text(v)) ? null : 'That doesn’t look like an email address. Check for a missing @ or dot.';
export const minLength = (n, label = 'This') => (v) => (!text(v) || text(v).length >= n ? null : `${label} needs at least ${n} characters.`);
export const maxLength = (n, label = 'This') => (v) => (text(v).length <= n ? null : `${label} can be at most ${n} characters.`);
export const matches = (other, message) => (v, all) => (v === all[other] ? null : message);
export const url = (v) => {
  const s = text(v);
  if (!s) return null;
  try {
    return new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`).hostname.includes('.') ? null : 'Enter a web address like example.com.';
  } catch {
    return 'Enter a web address like example.com.';
  }
};
export const rules = (...checks) => (v, all) => {
  for (const check of checks) {
    const m = check(v, all);
    if (m) return m;
  }
  return null;
};
