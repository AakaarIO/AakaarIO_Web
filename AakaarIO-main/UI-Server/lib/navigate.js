'use client';

// useRouter() from next/navigation, plus one thing: push() and replace() tell
// NavSkeleton which page is opening, so a button navigation (Start with AI,
// Use Template, sign-in …) shows the dotted-grid skeleton exactly like a
// clicked <Link> does. Import it in place of next/navigation's useRouter.

import { useMemo } from 'react';
import { useRouter as useNextRouter } from 'next/navigation';

export const NAVIGATE_EVENT = 'aakaar:navigate';

/** Announce a navigation to `href` (a path or URL); NavSkeleton ignores same-page ones. */
export function signalNavigation(href) {
  if (typeof window === 'undefined' || typeof href !== 'string') return;
  try {
    const url = new URL(href, window.location.href);
    if (url.origin !== window.location.origin) return;
    window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT, { detail: url.pathname }));
  } catch {
    /* not a URL — nothing to announce */
  }
}

export function useRouter() {
  const router = useNextRouter();
  return useMemo(
    () => ({
      ...router,
      push: (href, opts) => {
        signalNavigation(href);
        return router.push(href, opts);
      },
      replace: (href, opts) => {
        signalNavigation(href);
        return router.replace(href, opts);
      },
    }),
    [router],
  );
}
