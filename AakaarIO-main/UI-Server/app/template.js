'use client';

// Next re-mounts this for every page (unlike layout.js), and its effect runs
// once the new page has rendered — the moment NavSkeleton waits for. It adds
// no Suspense boundary (unlike loading.js), so pages keep the state they set
// while they first load.

import { useEffect } from 'react';

export default function Template({ children }) {
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('aakaar:page-ready', { detail: window.location.pathname }));
  }, []);
  return children;
}
