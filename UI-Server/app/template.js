'use client';

// Next re-mounts this for every page (unlike layout.js), and its effect runs
// once the new page has rendered — the moment NavSkeleton waits for. It adds
// no Suspense boundary, so pages keep the state they set while they first load.

import { useEffect, useRef } from 'react';

// First load only: fades the page in (180ms, opacity + 6px rise) when it was
// ready before the boot loader appears (450ms). Page switches are animated by
// the <ViewTransition> in app/layout.js instead. Animates the page's own
// elements with the Web Animations API, transform/opacity only and nothing
// left behind afterwards, so layout is untouched.
function fadeInPage(start) {
  if (!start || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (let el = start.nextElementSibling; el && !el.hasAttribute('data-page-end'); el = el.nextElementSibling) {
    el.animate(
      [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }],
      { duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
  }
}

let firstLoad = true;
const APP_RE = /^\/(prompt-entry|editor|templates|gallery|deployments|deployer|maintenance|settings|code)(\.html)?(\/|$)/;

export default function Template({ children }) {
  const startRef = useRef(null);
  useEffect(() => {
    const path = window.location.pathname;
    // app pages use the larger scale in app-ui.css (also set before paint in layout.js)
    const m = path.match(APP_RE);
    if (m) document.documentElement.setAttribute('data-app', m[1] === 'editor' || m[1] === 'code' ? 'fixed' : 'zoom');
    else document.documentElement.removeAttribute('data-app');
    window.dispatchEvent(new CustomEvent('aakaar:page-ready', { detail: path }));
    // No route overlay: it covered the new page while it was rendering and
    // made page switches feel laggy. Pages appear immediately.
    if (firstLoad && performance.now() <= 450) fadeInPage(startRef.current);
    if (firstLoad) firstLoad = false;
    return undefined;
  }, []);
  return (
    <>
      <span ref={startRef} hidden data-page-start="" />
      {children}
      <span hidden data-page-end="" />
    </>
  );
}
