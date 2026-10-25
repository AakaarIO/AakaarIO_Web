'use client';

// lib/singleFlight.js — one submission at a time.
//
// A button's `disabled={busy}` only takes effect after React re-renders, so a
// double-click (or Enter + click) in the same instant still fires the handler
// twice. A ref changes immediately: wrap a submit handler and repeats are
// ignored until the first one finishes. The server enforces duplicates too
// (idempotent orders, cooldowns, deduplicated requests) — this just stops the
// browser sending them.
//
//   const single = useSingleFlight();
//   <form onSubmit={(e) => single(handleSubmit, e)}> … </form>

import { useCallback, useRef } from 'react';

export function useSingleFlight() {
  const inFlight = useRef(false);
  return useCallback(async (fn, ...args) => {
    args[0]?.preventDefault?.();
    if (inFlight.current) return undefined;
    inFlight.current = true;
    try {
      return await fn(...args);
    } finally {
      inFlight.current = false;
    }
  }, []);
}
