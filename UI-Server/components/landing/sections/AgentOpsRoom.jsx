'use client';

/**
 * The AI operations room — one shared, living workspace where every
 * AakaarIO mascot is at work (the 3D scene is ../agents/opsRoomStage.js).
 *
 * No names, labels or cards: the room and the team working in it are the
 * whole section. The scene loads a couple of screens before the section
 * scrolls in (three.js stays out of the page's first load), renders only
 * while it's on screen and the tab is visible, and with reduced motion —
 * the system setting or the app's own — shows a single still frame.
 * Without WebGL the section isn't shown at all.
 */

import { useEffect, useRef, useState } from 'react';
import { useUserSettings, prefersReducedMotion } from '@/lib/userSettings';
import s from './AgentOpsRoom.module.css';

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

export default function AgentOpsRoom() {
  const sectionRef = useRef(null);
  const stageHost = useRef(null);
  const settings = useUserSettings();
  const [state, setState] = useState('waiting'); // waiting · ready · unavailable
  const reduceSetting = !!settings.reduceMotion;

  useEffect(() => {
    const section = sectionRef.current;
    const host = stageHost.current;
    if (!section || !host) return undefined;
    let stage = null;
    let disposed = false;
    let visible = false;
    const sync = () => stage?.setActive(visible && document.visibilityState === 'visible');

    // Load ahead of time, measured from the document scroll: the landing page
    // scrolls inside a clipping smooth-scroll wrapper, where observer margins
    // don't reach.
    let started = false;
    const docTop = () => {
      let y = 0;
      for (let n = section; n; n = n.offsetParent) y += n.offsetTop;
      return y;
    };
    const start = async () => {
      if (!webglAvailable()) {
        setState('unavailable');
        return;
      }
      try {
        const { createOpsRoom } = await import('../agents/opsRoomStage');
        if (disposed) return;
        const st = await createOpsRoom(host, { reducedMotion: reduceSetting || prefersReducedMotion() });
        if (disposed) {
          st.dispose();
          return;
        }
        stage = st;
        setState('ready');
        sync();
      } catch {
        if (!disposed) setState('unavailable');
      }
    };
    const check = () => {
      if (started || window.scrollY + window.innerHeight * 2.5 < docTop()) return;
      started = true;
      window.removeEventListener('scroll', check);
      start();
    };
    window.addEventListener('scroll', check, { passive: true });
    const first = setTimeout(check, 0);

    // Render only while some of the room is actually on screen.
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      sync();
    });
    io.observe(host);
    document.addEventListener('visibilitychange', sync);

    return () => {
      disposed = true;
      clearTimeout(first);
      window.removeEventListener('scroll', check);
      document.removeEventListener('visibilitychange', sync);
      io.disconnect();
      stage?.dispose();
    };
  }, [reduceSetting]);

  if (state === 'unavailable') return null;

  return (
    <section ref={sectionRef} className={s.section} aria-labelledby="ops-room-title">
      <header className={s.head}>
        <span className={s.eyebrow}>
          <i aria-hidden="true" />
          Inside AakaarIO
        </span>
        <h2 id="ops-room-title" className={s.title}>
          Your AI team, <span>at work</span>
        </h2>
      </header>
      <div className={s.room} data-state={state}>
        <div
          ref={stageHost}
          className={s.stage}
          role="img"
          aria-label="An animated scene: the AakaarIO AI agents working together in a shared operations room — coding, reviewing a blueprint, watching a deployment go live and monitoring dashboards."
        />
        <div className={s.loading} aria-hidden="true" />
        <div className={s.vignette} aria-hidden="true" />
      </div>
    </section>
  );
}
