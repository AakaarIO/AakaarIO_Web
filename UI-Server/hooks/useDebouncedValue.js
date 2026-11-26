'use client';

import { useEffect, useState } from 'react';

/** The value, once it has stopped changing for `delay` ms (typing stays instant). */
export function useDebouncedValue(value, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}
