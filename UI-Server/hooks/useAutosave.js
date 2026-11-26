'use client';

// Save a form by itself shortly after typing stops. The first value counts as
// saved; nothing is sent while `enabled` is false (e.g. a field has an error).
// Closing the form inside the wait still saves the last edit.

import { useEffect, useRef, useState } from 'react';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';

export function useAutosave({ value, save, enabled = true, delay = 800, onError }) {
  const [status, setStatus] = useState('idle'); // idle | saving | saved | error
  const debounced = useDebouncedValue(value, delay);
  const lastSaved = useRef(JSON.stringify(value));
  const saveRef = useRef(save);
  const latest = useRef({ value, enabled });
  useEffect(() => {
    saveRef.current = save;
    latest.current = { value, enabled };
  });

  useEffect(() => {
    const serialized = JSON.stringify(debounced);
    if (!enabled || serialized === lastSaved.current) return undefined;
    let cancelled = false;
    setStatus('saving');
    Promise.resolve(saveRef.current(debounced))
      .then(() => {
        lastSaved.current = serialized;
        if (!cancelled) setStatus('saved');
      })
      .catch((err) => {
        if (cancelled) return;
        setStatus('error');
        onError?.(err);
      });
    return () => {
      cancelled = true;
    };
  }, [debounced, enabled]);

  useEffect(
    () => () => {
      const { value: last, enabled: ok } = latest.current;
      const serialized = JSON.stringify(last);
      if (ok && serialized !== lastSaved.current) {
        lastSaved.current = serialized;
        Promise.resolve(saveRef.current(last)).catch(() => {});
      }
    },
    []
  );

  return { status };
}
