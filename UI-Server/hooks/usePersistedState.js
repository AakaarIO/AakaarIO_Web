'use client';

// useState backed by localStorage. SSR-safe: the server and first client
// render use `initial`, then the stored value takes over. Stays in sync
// across tabs and across every component using the same key.

import { useCallback, useSyncExternalStore } from 'react';

const EVENT = 'aakaar:persisted-state';
const cache = new Map();

function read(key, initial) {
  let raw = null;
  try {
    raw = window.localStorage.getItem(key);
  } catch {}
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.value;
  let value = initial;
  if (raw != null) {
    try {
      value = JSON.parse(raw);
    } catch {}
  }
  cache.set(key, { raw, value });
  return value;
}

export function usePersistedState(key, initial) {
  const subscribe = useCallback(
    (notify) => {
      const onStorage = (e) => (!e.key || e.key === key) && notify();
      const onLocal = (e) => e.detail === key && notify();
      window.addEventListener('storage', onStorage);
      window.addEventListener(EVENT, onLocal);
      return () => {
        window.removeEventListener('storage', onStorage);
        window.removeEventListener(EVENT, onLocal);
      };
    },
    [key]
  );
  const value = useSyncExternalStore(subscribe, () => read(key, initial), () => initial);
  const set = useCallback(
    (next) => {
      const current = read(key, initial);
      const resolved = typeof next === 'function' ? next(current) : next;
      try {
        window.localStorage.setItem(key, JSON.stringify(resolved));
      } catch {}
      window.dispatchEvent(new CustomEvent(EVENT, { detail: key }));
    },
    [key]
  );
  return [value, set];
}
