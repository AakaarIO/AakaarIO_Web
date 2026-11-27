'use client';

/**
 * NavSkeleton — the dotted-grid skeleton while the app switches pages.
 *
 * Shown when an in-app link is clicked — or a button navigates with
 * router.push/replace from '@/lib/navigate' — and the next page takes more than a
 * moment (its code downloading, or compiling in dev); hidden as soon as the
 * new page has rendered (app/template.js signals it). It's drawn in the
 * destination page's own layout and covers the page being left, header
 * included.
 *
 * Deliberately not an app/loading.js: that wraps every page in a Suspense
 * boundary, and React then drops state that a page sets while it first loads
 * (e.g. BuildIO's description handed over by "Use Template"). This sits
 * beside the page instead and never touches its rendering.
 */

import { useEffect, useState } from 'react';
import MascotLoader from '@/components/kit/MascotLoader';
import k from '@/components/kit/kit.module.css';
import { layoutFor } from './skeletonLayouts';
import { NAVIGATE_EVENT } from '@/lib/navigate';

const SHOW_AFTER = 450; // ms — only slow switches show the loader; faster ones get the page transition (app/layout.js)
const GIVE_UP = 10000; // ms — never cover the page for long if a navigation stalls

export default function NavSkeleton() {
  const [target, setTarget] = useState(null);
  const [show, setShow] = useState(false);

  // An in-app link to another page was clicked. Capture phase: Next's <Link>
  // calls preventDefault() in its own handler, which runs after this.
  useEffect(() => {
    const onClick = (e) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      setTarget(url.pathname);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  // A button navigated in code (useRouter from '@/lib/navigate').
  useEffect(() => {
    const onNavigate = (e) => {
      if (e.detail && e.detail !== window.location.pathname) setTarget(e.detail);
    };
    window.addEventListener(NAVIGATE_EVENT, onNavigate);
    return () => window.removeEventListener(NAVIGATE_EVENT, onNavigate);
  }, []);

  // The new page has rendered (app/template.js). Not the path changing: Next
  // updates the path as soon as a link is clicked, before the page is ready.
  useEffect(() => {
    const onReady = () => {
      setTarget(null);
      setShow(false);
    };
    window.addEventListener('aakaar:page-ready', onReady);
    return () => window.removeEventListener('aakaar:page-ready', onReady);
  }, []);

  useEffect(() => {
    if (!target) return undefined;
    const showT = setTimeout(() => setShow(true), SHOW_AFTER);
    const giveUp = setTimeout(() => {
      setTarget(null);
      setShow(false);
    }, GIVE_UP);
    return () => {
      clearTimeout(showT);
      clearTimeout(giveUp);
    };
  }, [target]);

  if (!show || !target) return null;
  // drawn in the shape of the page being opened (skeletonLayouts.js); none for sign-in / sign-up
  const layout = layoutFor(target);
  if (layout === 'none') return null;
  return (
    <div className={k.navLoader}>
      <MascotLoader fullPage label="Loading page" lines={['Opening the page…', 'Loading your data…']} />
    </div>
  );
}
