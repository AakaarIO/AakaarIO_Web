'use client';

/**
 * NavProgress — a thin line across the top while the app switches pages.
 *
 * Starts when an in-app link is clicked, or a button navigates with
 * router.push/replace from '@/lib/navigate', and the next page takes more than
 * a moment (its code downloading, or compiling in dev). It ends when the new
 * page has rendered (app/template.js signals it). Nothing is covered: the page
 * being left stays readable and usable until the new one is there.
 *
 * Deliberately not an app/loading.js: that wraps every page in a Suspense
 * boundary, and React then drops state that a page sets while it first loads
 * (e.g. BuildIO's description handed over by "Use Template"). This sits
 * beside the page instead and never touches its rendering.
 */

import { useEffect, useState } from 'react';
import { NAVIGATE_EVENT } from '@/lib/navigate';
import s from './NavProgress.module.css';

const SHOW_AFTER = 120; // ms: a switch faster than this shows nothing
const GIVE_UP = 10000; // ms: a stalled navigation does not leave the line up
const FINISH = 360; // ms: the line fills and fades, then resets (NavProgress.module.css)

export default function NavProgress() {
  const [target, setTarget] = useState(null);
  // idle (not drawn) → loading (creeping forward) → done (fills, fades) → idle
  const [phase, setPhase] = useState('idle');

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
      setPhase((p) => (p === 'loading' ? 'done' : 'idle'));
    };
    window.addEventListener('aakaar:page-ready', onReady);
    return () => window.removeEventListener('aakaar:page-ready', onReady);
  }, []);

  useEffect(() => {
    if (!target) return undefined;
    const showT = setTimeout(() => setPhase('loading'), SHOW_AFTER);
    const giveUp = setTimeout(() => {
      setTarget(null);
      setPhase((p) => (p === 'loading' ? 'done' : 'idle'));
    }, GIVE_UP);
    return () => {
      clearTimeout(showT);
      clearTimeout(giveUp);
    };
  }, [target]);

  useEffect(() => {
    if (phase !== 'done') return undefined;
    const t = setTimeout(() => setPhase('idle'), FINISH);
    return () => clearTimeout(t);
  }, [phase]);

  return (
    <div className={s.track} data-phase={phase} role="status">
      <span className={s.bar} />
      {phase === 'loading' && <span className={s.label}>Loading page</span>}
    </div>
  );
}
