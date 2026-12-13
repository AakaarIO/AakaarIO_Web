"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * useState backed by localStorage. SSR-safe: the server and the first client
 * render use `initial`, then the stored value takes over, so markup always
 * matches during hydration. Stays in sync across tabs and across every
 * component using the same key.
 */

const EVENT = "orion:persisted-state";
const cache = new Map<string, { raw: string | null; value: unknown }>();

function readRaw(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

export function usePersistedState<T>(
  key: string,
  initial: T,
): [T, (next: T | ((prev: T) => T)) => void] {
  const getSnapshot = useCallback((): T => {
    const raw = readRaw(key);
    const hit = cache.get(key);
    if (hit && hit.raw === raw) return hit.value as T; // stable reference for React
    let value: T = initial;
    if (raw !== null) {
      try {
        value = JSON.parse(raw) as T;
      } catch {
        value = initial;
      }
    }
    cache.set(key, { raw, value });
    return value;
  }, [key, initial]);

  const value = useSyncExternalStore(subscribe, getSnapshot, () => initial);

  const setValue = useCallback(
    (next: T | ((prev: T) => T)) => {
      const prev = getSnapshot();
      const resolved = typeof next === "function" ? (next as (p: T) => T)(prev) : next;
      try {
        window.localStorage.setItem(key, JSON.stringify(resolved));
      } catch {
        // Storage full or blocked (private mode): keep working without saving.
        cache.set(key, { raw: readRaw(key), value: resolved });
      }
      window.dispatchEvent(new Event(EVENT));
    },
    [key, getSnapshot],
  );

  return [value, setValue];
}
