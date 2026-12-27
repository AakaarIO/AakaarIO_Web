'use client';

// The story: the hero (chapter 0, passed in as children) and the chapters, with
// one canvas (storyStage.js) stuck behind all of it while they scroll by. This
// file only measures the scroll; what the scene shows is in beats.js, and the
// layout, pinned or not, is in home.module.css.
//
// The scene loads once the browser is idle; on phones, where the hero has none,
// on the first scroll towards chapter 1. Without WebGL, with reduced motion or
// without scripts nothing is pinned and the chapters are plain sections.

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useUserSettings } from '@/lib/userSettings';
import { CHAPTERS } from './chapters';
import s from '../home.module.css';

const PINNED = CHAPTERS.filter((c) => c.view);
const PLAIN = CHAPTERS.filter((c) => !c.view);
const AHEAD = 0.08; // a chapter's text comes in while its scene is still arriving

function webglAvailable() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

export default function Story({ children }) {
  const rootRef = useRef(null);
  const sceneRef = useRef(null);
  const frameRef = useRef(null);
  const pinnedRef = useRef(null);
  const [now, setNow] = useState(0); // the chapter whose text is showing
  const [flat, setFlat] = useState(false); // no WebGL
  const { reduceMotion } = useUserSettings();

  useEffect(() => {
    const scene = sceneRef.current;
    const pinned = pinnedRef.current;
    if (flat || !scene.checkVisibility()) return undefined; // the plain version
    gsap.registerPlugin(ScrollTrigger);

    let stage = null;
    let asked = false;
    let gone = false;
    let onScreen = false;
    let at = 0;
    const phone = window.matchMedia('(max-width: 47.99em)');
    const sync = () => stage?.setActive(onScreen && !document.hidden);

    const load = async () => {
      if (asked || gone) return;
      asked = true;
      if (!webglAvailable()) {
        setFlat(true);
        return;
      }
      try {
        const { createStoryStage } = await import('./storyStage');
        if (gone) return;
        const made = await createStoryStage(scene, frameRef.current);
        if (gone) {
          made.dispose();
          return;
        }
        stage = made;
        read();
        sync();
      } catch {
        if (!gone) setFlat(true);
      }
    };

    // Where the page is on the story: the hero is 0 to 1, then one per chapter.
    const read = () => {
      const y = window.scrollY;
      const start = rootRef.current.offsetTop + pinned.offsetTop;
      const each = (pinned.offsetHeight - window.innerHeight) / PINNED.length;
      at = y < start ? y / start : Math.min(1 + (y - start) / each, 1 + PINNED.length);
      stage?.setProgress(at, start - y);
      pinned.style.setProperty('--at', at.toFixed(3));
      setNow(Math.max(0, Math.min(PINNED.length - 1, Math.floor(at + AHEAD) - 1)));
      if (phone.matches && y > 0 && start - y < window.innerHeight) load();
    };
    const trigger = ScrollTrigger.create({
      trigger: rootRef.current,
      start: 0,
      end: 'bottom top',
      onUpdate: read,
      onRefresh: read,
    });

    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      sync();
    });
    observer.observe(scene);
    const onPointer = (e) => {
      if (e.pointerType === 'mouse') stage?.setPointer(e.clientX, e.clientY);
    };
    const start = () => {
      if (!phone.matches) load();
    };
    // Safari has no requestIdleCallback
    const idle = window.requestIdleCallback ? requestIdleCallback(start, { timeout: 2500 }) : setTimeout(start, 600);
    window.addEventListener('pointermove', onPointer, { passive: true });
    document.addEventListener('visibilitychange', sync);
    phone.addEventListener('change', start);
    return () => {
      gone = true;
      (window.cancelIdleCallback || clearTimeout)(idle);
      trigger.kill();
      observer.disconnect();
      window.removeEventListener('pointermove', onPointer);
      document.removeEventListener('visibilitychange', sync);
      phone.removeEventListener('change', start);
      stage?.dispose();
    };
  }, [flat, reduceMotion]);

  return (
    <>
      <div ref={rootRef} className={s.story} data-flat={flat || undefined}>
        <div className={s.sceneTrack} aria-hidden="true">
          <div ref={sceneRef} className={s.scene}>
            <div ref={frameRef} className={s.sceneFrame} />
          </div>
        </div>
        {children}
        <section
          id="story"
          ref={pinnedRef}
          className={`${s.anchor} ${s.pinned}`}
          aria-label="How it works"
          style={{ '--chapters': PINNED.length }}
        >
          <div className={s.panel}>
            <div className={`${s.container} ${s.panelRow}`}>
              <div className={s.chapterTexts}>
                {PINNED.map(({ id, title, text }, i) => (
                  <div key={id} className={`${s.stack} ${s.chapterText}`} data-on={i === now || undefined}>
                    <h2 className={s.h2}>{title}</h2>
                    <p className={s.lead}>{text}</p>
                  </div>
                ))}
              </div>
              <div className={s.rail} aria-hidden="true">
                {CHAPTERS.map(({ id }, i) => (
                  <i key={id} style={{ '--i': i + 1 }} />
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>
      {PLAIN.map(({ id, title, text }) => (
        <section key={id} className={`${s.container} ${s.section} ${s.stack}`}>
          <h2 className={s.h2}>{title}</h2>
          <p className={s.lead}>{text}</p>
        </section>
      ))}
      <section className={`${s.container} ${s.section} ${s.stack}`}>
        <h2 className={s.h2}>Your turn.</h2>
        <Link href="/prompt-entry" className={s.button}>
          Start building
          <ArrowRight className={s.arrow} size={16} aria-hidden="true" />
        </Link>
      </section>
    </>
  );
}
