'use client';

// Fades the boot skeleton (BootSkeleton) out once the app is running.
// Waits a frame so the page under it has painted its hydrated state first.

import { useEffect } from 'react';

export default function BootDone() {
  useEffect(() => {
    const el = document.getElementById('aakaar-boot');
    if (!el) return undefined;
    const id = requestAnimationFrame(() => {
      el.dataset.done = 'true';
    });
    return () => cancelAnimationFrame(id);
  }, []);
  return null;
}
