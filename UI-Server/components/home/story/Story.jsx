'use client';

// The story: the hero (chapter 0, passed in as children), the chapters and the
// finale, with one canvas (storyStage.js) stuck behind all of it while they
// scroll by. This file only measures the scroll; what the scene shows is in
// beats.js, and the layout, pinned or not, is in home.module.css.
//
// Behind the canvas is the sky (../sky.js), which starts as the hero's and takes
// each chapter's colours as the page moves (skyStates.js).
//
// The sky starts once the browser is idle, and so does the scene; on phones,
// where the hero has none, the scene waits for the first scroll towards chapter 1. Until it is ready, and wherever there
// is no scene (no WebGL, reduced motion, no scripts, old browsers), each chapter
// shows its picture. In that last case nothing is pinned either: the chapters
// are plain sections.

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useUserSettings } from '@/lib/userSettings';
import { createSky } from '../sky';
import { CHAPTERS, FINALE } from './chapters';
import Poster from './Poster';
import { skyAt } from './skyStates';
import s from '../home.module.css';

const PINNED = [...CHAPTERS, FINALE];
const AHEAD = 0.08; // a chapter's text comes in while its scene is still arriving
const FADE = 700; // ms the canvas takes to come in over the picture
// Without the moving sky (reduced motion, no WebGL, no scripts) each chapter's
// picture gets its two colours as a still glow: the tokens in home.module.css.
const TOKEN = { sky: '--sky', lilac: '--air-lilac', peach: '--air-peach', mint: '--mint', butter: '--butter', pink: '--pink' };
const glowOf = ([first, second] = ['sky', 'peach']) => ({ '--glow-a': `var(${TOKEN[first]})`, '--glow-b': `var(${TOKEN[second]})` });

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
  const skyRef = useRef(null);
  const frameRef = useRef(null);
  const pinnedRef = useRef(null);
  const railRef = useRef(null);
  const [now, setNow] = useState(0); // the chapter whose text is showing
  const [flat, setFlat] = useState(false); // no WebGL
  const [live, setLive] = useState(null); // 'in' while the scene fades in over the pictures, then 'on'
  const { reduceMotion } = useUserSettings();

  useEffect(() => {
    const scene = sceneRef.current;
    const pinned = pinnedRef.current;
    // Not laid out means the styles chose the plain version (Safari before 17.4
    // has no checkVisibility).
    if (flat || scene.offsetHeight === 0) return undefined;
    gsap.registerPlugin(ScrollTrigger);

    let stage = null;
    let sky = null;
    let asked = false;
    let skyAsked = false;
    let gone = false;
    let onScreen = false;
    let at = 0;
    let fade = 0;
    const phone = window.matchMedia('(max-width: 47.99em)');
    const sync = () => {
      stage?.setActive(onScreen && !document.hidden);
      sky?.setActive(onScreen && !document.hidden);
    };

    // Where the scene sits on the screen, for the sky's glow: its middle, and a
    // radius that covers the island (parts of the screen, y from the bottom).
    let place = { x: 0.74, y: 0.46, rx: 0.3, ry: 0.5 };
    const look = () => skyAt(at, place, phone.matches);
    const measure = () => {
      const frame = frameRef.current;
      const { clientWidth: width, clientHeight: height } = scene;
      if (!width || !height) return;
      const radius = 0.8 * Math.min(frame.offsetWidth, frame.offsetHeight);
      place = {
        x: (frame.offsetLeft + frame.offsetWidth / 2) / width,
        y: 1 - (frame.offsetTop + frame.offsetHeight / 2) / height,
        rx: radius / width,
        ry: radius / height,
      };
      sky?.set(look());
    };
    const startSky = async () => {
      if (skyAsked) return;
      skyAsked = true;
      const made = await createSky(skyRef.current, look());
      if (gone) made?.dispose();
      else sky = made; // null without WebGL: the hero keeps its CSS sky
      sync();
    };
    const show = () => {
      setLive('in');
      fade = setTimeout(() => setLive('on'), FADE);
    };
    const hide = () => {
      clearTimeout(fade);
      setLive(null);
    };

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
        const made = await createStoryStage(scene, frameRef.current, { at, onLost: hide, onBack: show });
        if (gone) {
          made.dispose();
          return;
        }
        stage = made;
        read();
        sync();
        show();
        if (process.env.NODE_ENV !== 'production' && new URLSearchParams(window.location.search).has('capture')) {
          (await import('./capture')).capture();
        }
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
      sky?.set(look());
      // on the rail itself: higher up, every frame would restyle all that is below
      railRef.current.style.setProperty('--at', at.toFixed(3));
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
    const resized = new ResizeObserver(measure);
    resized.observe(scene);
    resized.observe(frameRef.current);
    const onPointer = (e) => {
      if (e.pointerType === 'mouse') stage?.setPointer(e.clientX, e.clientY);
    };
    const start = () => {
      startSky();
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
      hide();
      trigger.kill();
      observer.disconnect();
      resized.disconnect();
      sky?.dispose();
      window.removeEventListener('pointermove', onPointer);
      document.removeEventListener('visibilitychange', sync);
      phone.removeEventListener('change', start);
      stage?.dispose();
    };
  }, [flat, reduceMotion]);

  // On Android the page gets shorter when the keyboard opens, and with it every
  // svh. Eight screens of story would shrink away above the closing prompt, and
  // the field being typed in would be gone, so the story keeps its length.
  useEffect(() => {
    if (!window.matchMedia('(pointer: coarse)').matches) return undefined;
    const { style } = rootRef.current;
    const isField = (element) => !!element?.matches?.('input, textarea');
    let width = 0;
    const hold = ({ target }) => {
      const screen = sceneRef.current.offsetHeight; // 0 where nothing is pinned
      if (!isField(target) || !screen) return;
      width = window.innerWidth;
      style.setProperty('--screen', `${screen}px`);
    };
    const release = () => {
      if (!isField(document.activeElement) || window.innerWidth !== width) style.removeProperty('--screen');
    };
    document.addEventListener('focusin', hold);
    window.addEventListener('resize', release);
    return () => {
      document.removeEventListener('focusin', hold);
      window.removeEventListener('resize', release);
    };
  }, []);

  return (
    <div ref={rootRef} className={s.story} data-flat={flat || undefined} data-live={live || undefined}>
      <div className={s.sceneTrack} aria-hidden="true">
        <div ref={sceneRef} className={s.scene}>
          <div ref={skyRef} className={s.storySky} />
          <div ref={frameRef} className={s.sceneFrame} />
        </div>
      </div>
      {/* The hero's picture is the largest thing on a wide screen, so fetch it
          first; phones don't show it and don't fetch it. */}
      <link rel="preload" as="image" type="image/webp" href="/home/chapter-0.webp" media="(min-width: 48em)" fetchPriority="high" />
      <Poster chapter={0} className={s.heroPoster} />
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
              {PINNED.map(({ id, title, text, glow }, i) => (
                <div key={id} className={s.chapter} data-on={i === now || undefined} style={glowOf(glow)}>
                  <Poster chapter={i + 1} />
                  <div className={`${s.stack} ${s.chapterText}`}>
                    <h2 className={s.h2}>{title}</h2>
                    {text ? (
                      <p className={s.lead}>{text}</p>
                    ) : (
                      <Link href="/prompt-entry" className={s.button}>
                        Start building
                        <ArrowRight className={s.arrow} size={16} aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div ref={railRef} className={s.rail} aria-hidden="true">
              {CHAPTERS.map(({ id }, i) => (
                <i key={id} style={{ '--i': i + 1 }} />
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
