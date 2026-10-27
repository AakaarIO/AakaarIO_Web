'use client';

// Bolt — the AakaarIO robot, sitting on the top-right corner of the prompt
// box and guiding you through it.
//
//  • Says the one useful thing for right now: a hello for the current mode,
//    then — once you pause typing — what would make the description better
//    (the same detail levels as the meter), a note when you pick a template,
//    "building…" while it works, and a friendly line if something fails.
//  • Reacts: reads along while you type, nods when the description gets
//    better, cheers when it's detailed enough, works on his laptop while
//    the blueprint builds, looks sad on an error, waves when you hover him.
//  • Hover something that's worth a sentence and he explains it — once per
//    kind of thing per visit, looking and pointing at it. He's selective
//    (boltExplain.js skips the self-explanatory and adapts to what you've
//    done), waits for you to rest on it, leaves a gap between explanations,
//    and keeps quiet while you type or the project builds.
//  • Left alone he has a routine (boltStage.js): rests, strolls along the
//    box's top edge and back, works on his laptop, listens to music (♪
//    notes float over him). The stroll only goes as far as the free edge —
//    measured up to the last mode tab, so he never walks behind it.
//  • Click him for another tip. × hides the current bubble, and so does
//    moving the pointer off him (instantly; onto the bubble keeps it). While
//    the pointer is on the bubble (or on him) it never hides; explanations
//    of other things stay up long enough to read even after you move on.
//
// The 3D stage (boltStage.js, Three.js) loads lazily; without WebGL Bolt
// simply isn't shown. /settings can turn him off (nothing loads at all),
// or just his hover explanations or idle activities; "Reduce motion" there
// rebuilds him in his calm mode. Hidden on narrow screens and during the request
// hand-off animation. Honours prefers-reduced-motion.

import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import styles from '../prompt-entry.module.css';
import { explain } from './boltExplain';
import { useUserSettings, prefersReducedMotion } from '@/lib/userSettings';

const W = 280; // canvas size (px); he's ~80px tall sitting. His corner is
// HOME px in from the right; the rest is room to stroll. 150px tall (not the
// 100 he needs sitting) so his helmet isn't cut off when he stands up to
// stroll or wave — same scale and seat line on the box edge, more headroom.
const H = 150;
// boltStage's VIEW_TOP / VIEW_BOTTOM (not imported: that would pull Three.js
// into the page's main bundle — the stage loads lazily).
const BASE_SCALE = 100 / (2.05 + 0.32); // CSS px per world unit at the original size
const VIEW_TOP = -0.32 + H / BASE_SCALE;
const SEAT = Math.floor(VIEW_TOP * BASE_SCALE); // canvas px from its top to the box edge
const HOME = 56;
const MAX_STROLL = 150; // px
const TYPING_PAUSE = 900; // ms after the last keystroke before he speaks
const SHOW_FOR = 9000;
const HOVER_DELAY = 600; // ms resting on something before he explains it
const HOVER_LINGER = 900; // ms at least he keeps explaining after you move off…
const readTime = (text) => Math.min(7000, Math.max(2500, String(text).length * 55)); // …or until it's had time to be read
const AFTER_HOLD = 3000; // ms a tip stays after the pointer leaves the bubble
const HOVER_GAP = 6000; // ms at least between two explanations
const QUIET_AFTER_TYPING = 2500; // ms after a keystroke before he explains anything
const explained = new Set(); // kinds of things already explained this visit

const HELLO = {
  frontend: 'Hi, I’m Bolt! Describe the website you want — who it’s for and the pages it needs.',
  backend: 'Hi, I’m Bolt! Tell me what your API should do — the data it keeps and who uses it.',
  fullstack: 'Hi, I’m Bolt! Describe your app — what people can do in it, and the data it keeps.',
};
const LEVEL_TIPS = [
  'Keep going — add who it’s for and the main thing it should do.',
  'Good start! Name the sections you want, like pricing, testimonials or a contact form.',
  'Looking good. Got a style in mind? Minimal, bold, playful — or your brand colours.',
  null, // filled in with the shortcut
];
const MODE_NOTES = {
  frontend: 'Website mode — I’ll plan the pages and design them for you.',
  backend: 'Backend mode — pick the kind of API below, then describe the data.',
  fullstack: 'Complete app — the website and its backend, planned together.',
};
const EXTRA_TIPS = [
  'Tip: a template on the left fills in a strong starting description you can edit.',
  'Tip: mention the audience — “for busy parents” shapes the copy and the layout.',
  'Tip: list the pages you need, e.g. Home, Pricing, About, Contact.',
  'Tip: say what visitors should do — sign up, book, buy or get in touch.',
];

// Off in /settings → render nothing (and load nothing).
export default function BoltGuide(props) {
  const settings = useUserSettings();
  if (!settings.bolt) return null;
  return <Bolt {...props} explainOn={settings.boltExplain} routineOn={settings.boltRoutine} calm={settings.reduceMotion} />;
}

function Bolt({ prompt, level, mode, template, isLoading, error, shortcut = 'Ctrl', hidden, explainOn, routineOn, calm }) {
  const hostRef = useRef(null);
  const stageRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [typing, setTyping] = useState(false);
  const [dismissed, setDismissed] = useState([]); // tip ids hidden (× or moving off Bolt)
  const [expired, setExpired] = useState(null);
  const [modeNote, setModeNote] = useState(null);
  const [extra, setExtra] = useState(null);
  const extraIndex = useRef(0);
  const prevLevel = useRef(level);
  const prevMode = useRef(mode);
  const firstPrompt = useRef(true);
  const rootRef = useRef(null);
  const hitRef = useRef(null);
  const notesRef = useRef(null);
  const robotX = useRef(W - HOME); // his x in the canvas, CSS px (from onFrame)
  const [hoverTip, setHoverTip] = useState(null);
  // Pointer on the bubble or on Bolt: nothing hides while you're reading.
  const [held, setHeld] = useState(false);
  const heldRef = useRef(false);
  const hold = (v) => {
    heldRef.current = v;
    setHeld(v);
  };
  // Run `fn` now, or once the pointer has left the bubble.
  // (A useCallback, not a ref: dev hot-reload refreshes callbacks on every
  // edit but keeps refs.)
  const whenFree = useCallback((fn) => {
    const attempt = () => (heldRef.current ? setTimeout(attempt, 400) : fn());
    attempt();
  }, []);
  const [activity, setActivity] = useState(null);

  // Boot the 3D stage (lazy chunk).
  useEffect(() => {
    let disposed = false;
    const reduced = prefersReducedMotion(); // system setting or /settings
    import('./boltStage')
      .then(({ createBoltStage }) => {
        if (disposed || !hostRef.current) return;
        try {
          stageRef.current = createBoltStage(hostRef.current, {
            reducedMotion: reduced,
            homeFromRight: HOME,
            viewTop: VIEW_TOP,
            onActivity: setActivity,
            // follow him without re-rendering: click area and music notes
            onFrame: (px) => {
              robotX.current = px;
              if (hitRef.current) hitRef.current.style.left = `${Math.round(px - 26)}px`;
              if (notesRef.current) notesRef.current.style.left = `${Math.round(px + 4)}px`;
            },
          });
          setReady(true);
          setTimeout(() => stageRef.current?.react('wave'), 700);
        } catch (err) {
          console.warn('[bolt] 3D robot unavailable:', err);
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      stageRef.current?.dispose();
      stageRef.current = null;
    };
  }, [calm]); // rebuilt when "Reduce motion" changes in /settings

  // Idle activities on/off (/settings).
  useEffect(() => {
    stageRef.current?.setRoutine(routineOn);
  }, [routineOn, ready, calm]);

  // How far he may stroll left along the edge: up to the last mode tab
  // (the tabs sit on top of the box's left side), at most MAX_STROLL.
  useEffect(() => {
    const root = rootRef.current;
    const composer = root?.parentElement;
    if (!ready || !composer) return undefined;
    const measure = () => {
      const tabs = composer.previousElementSibling?.lastElementChild?.getBoundingClientRect();
      const home = root.getBoundingClientRect().right - HOME;
      const room = tabs ? home - tabs.right - 40 : MAX_STROLL; // 40 ≈ half his width + a margin
      stageRef.current?.setWalkRoom(Math.max(0, Math.min(MAX_STROLL, room)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(composer);
    return () => ro.disconnect();
  }, [ready, calm]);

  // Typing: he reads along, and holds his tips until you pause.
  useEffect(() => {
    if (firstPrompt.current) {
      firstPrompt.current = false;
      return undefined;
    }
    const on = setTimeout(() => setTyping(true), 0);
    const off = setTimeout(() => setTyping(false), TYPING_PAUSE);
    return () => {
      clearTimeout(on);
      clearTimeout(off);
    };
  }, [prompt]);

  // What the explanations depend on, read by the listener without
  // re-subscribing on every keystroke.
  const ctxRef = useRef(null);
  const lastKeyAt = useRef(0);
  useEffect(() => {
    ctxRef.current = { styles, shortcut, hasPrompt: prompt.trim().length > 0, level, mode, template, isLoading, error };
  });
  useEffect(() => {
    lastKeyAt.current = Date.now();
  }, [prompt]);

  // Hover explanations — selective, once per kind of thing, unhurried.
  // Mouse / pen only (touch has no hover).
  useEffect(() => {
    if (!ready || hidden || !explainOn) return undefined;
    let showT = 0;
    let clearT = 0;
    let lastTarget = null;
    let showing = null; // id currently in the bubble
    let showingText = '';
    let lastShownAt = 0;
    const stop = () => {
      clearTimeout(showT);
      clearTimeout(clearT);
      if (!showing) return;
      // stay up until it's had time to be read (and while you're on it)
      const wait = Math.max(HOVER_LINGER, readTime(showingText) - (Date.now() - lastShownAt));
      clearT = setTimeout(() => {
        whenFree(() => {
          if (!showing) return;
          showing = null;
          setHoverTip(null);
          stageRef.current?.lookAt(null);
        });
      }, wait);
    };
    const onOver = (e) => {
      if (e.pointerType === 'touch' || e.target === lastTarget) return;
      lastTarget = e.target;
      const c = ctxRef.current;
      // on the bubble or Bolt himself: keep whatever he's saying
      if (rootRef.current?.contains(e.target)) {
        clearTimeout(showT);
        return undefined;
      }
      if (!c || c.isLoading || c.error) return stop();
      const found = explain(e.target, c);
      if (!found) return stop();
      clearTimeout(clearT);
      if (found.id === showing) return undefined; // still on the same thing
      clearTimeout(showT);
      if (explained.has(found.id)) return stop(); // already told you about this
      const t = e.target;
      showT = setTimeout(() => {
        const now = Date.now();
        // quiet while typing, and not one explanation straight after another
        if (now - lastKeyAt.current < QUIET_AFTER_TYPING || now - lastShownAt < HOVER_GAP || !t.isConnected) return;
        explained.add(found.id);
        showing = found.id;
        showingText = found.text;
        lastShownAt = now;
        setHoverTip({ id: `hover-${found.id}`, text: found.text });
        // turn toward the thing (offset from his head, ~60px above the
        // canvas bottom, in CSS px)
        const box = (t.closest('button, a, [role], label, li, section, textarea') || t).getBoundingClientRect();
        const me = rootRef.current?.getBoundingClientRect();
        if (me) stageRef.current?.lookAt({ x: box.left + box.width / 2 - (me.left + robotX.current), y: box.top + box.height / 2 - (me.bottom - 60) });
      }, HOVER_DELAY);
      return undefined;
    };
    const onLeavePage = () => {
      lastTarget = null;
      stop();
    };
    document.addEventListener('pointerover', onOver, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeavePage);
    return () => {
      clearTimeout(showT);
      clearTimeout(clearT);
      document.removeEventListener('pointerover', onOver);
      document.documentElement.removeEventListener('pointerleave', onLeavePage);
      stageRef.current?.lookAt(null);
    };
  }, [ready, hidden, explainOn]);

  // Mood follows the page.
  useEffect(() => {
    stageRef.current?.setState(isLoading ? 'thinking' : error ? 'error' : typing ? 'typing' : 'idle');
  }, [isLoading, error, typing, ready]);
  useEffect(() => {
    if (error) stageRef.current?.react('surprised');
  }, [error]);

  // Better description → a nod; detailed enough → a cheer.
  useEffect(() => {
    if (level > prevLevel.current) stageRef.current?.react(level === 3 ? 'cheer' : 'nod');
    prevLevel.current = level;
  }, [level]);

  // Mode switch → a short note about the new mode.
  useEffect(() => {
    if (mode === prevMode.current) return undefined;
    prevMode.current = mode;
    const show = setTimeout(() => setModeNote({ id: `mode-${mode}-${Date.now()}`, text: MODE_NOTES[mode] }), 0);
    const hide = setTimeout(() => whenFree(() => setModeNote(null)), 5000);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [mode]);

  // What to say, most important first.
  const hasPrompt = prompt.trim().length > 0;
  // Everything that applies right now, most important first (so moving off
  // Bolt can silence all of it); the first one shows.
  const candidates = [];
  if (isLoading) candidates.push({ id: 'loading', text: 'Planning your project — this takes a few seconds…' });
  if (hoverTip) candidates.push(hoverTip);
  if (error) candidates.push({ id: `error-${error}`, text: `Hmm — ${error.charAt(0).toLowerCase()}${error.slice(1)}` });
  if (extra) candidates.push(extra);
  if (modeNote) candidates.push(modeNote);
  if (template && hasPrompt) candidates.push({ id: `tpl-${template.id}-${level}`, text: `Nice pick! The ${template.name} template is filled in — change the details to make it yours.` });
  else if (!hasPrompt) candidates.push({ id: `hello-${mode}`, text: HELLO[mode] || HELLO.frontend });
  else candidates.push({ id: `level-${level}`, text: LEVEL_TIPS[level] || `That’s plenty to work with. Press ${shortcut} + Enter, or the arrow, to start.` });
  const tip = candidates[0];

  // Pointer moves off Bolt (and not onto his bubble): the bubble goes at once,
  // with everything queued behind it — it comes back only for something new.
  const leave = (e) => {
    hold(false);
    if (e?.relatedTarget instanceof Node && rootRef.current?.contains(e.relatedTarget)) return;
    setExtra(null);
    setDismissed((d) => [...new Set([...d, ...candidates.map((c) => c.id)])].slice(-40));
  };

  // A tip hides itself after a while (except "planning…") — never while
  // you're on it, and a few seconds after you leave — and stays hidden once
  // dismissed.
  const heldBefore = useRef(false);
  useEffect(() => {
    const justLeft = heldBefore.current && !held;
    heldBefore.current = held;
    if (!tip || tip.id === 'loading' || held) return undefined;
    const t = setTimeout(() => setExpired(tip.id), justLeft ? AFTER_HOLD : SHOW_FOR);
    return () => clearTimeout(t);
  }, [tip?.id, held]);

  const speaking = ready && !hidden && tip && !dismissed.includes(tip.id) && expired !== tip.id && (!typing || isLoading || !!extra || !!hoverTip);

  // Click Bolt: another tip.
  const nextTip = () => {
    const text = EXTRA_TIPS[extraIndex.current % EXTRA_TIPS.length];
    extraIndex.current += 1;
    const id = `extra-${extraIndex.current}`;
    setExtra({ id, text });
    stageRef.current?.react('nod');
    setTimeout(() => whenFree(() => setExtra((e) => (e?.id === id ? null : e))), 8000);
  };

  return (
    <div ref={rootRef} className={styles.bolt} data-hidden={hidden || !ready ? 'true' : undefined} style={{ width: W, height: H, top: -SEAT }}>
      <div ref={hostRef} className={styles.boltCanvas} />
      {activity === 'music' && (
        <span ref={notesRef} className={styles.boltNotes} aria-hidden="true">
          <span>♪</span>
          <span>♫</span>
          <span>♪</span>
        </span>
      )}
      <button
        ref={hitRef}
        type="button"
        className={styles.boltHit}
        onClick={nextTip}
        onMouseEnter={() => {
          stageRef.current?.setHover(true);
          hold(true);
        }}
        onMouseLeave={(e) => {
          stageRef.current?.setHover(false);
          leave(e);
        }}
        onFocus={() => stageRef.current?.setHover(true)}
        onBlur={() => stageRef.current?.setHover(false)}
        aria-label="Bolt, your guide — click for a tip"
        title="Bolt — click for a tip"
      />
      {speaking && (
        <div
          key={tip.id}
          className={styles.boltBubble}
          onMouseEnter={() => hold(true)}
          onMouseLeave={leave}
          // hover explanations follow the mouse, so they aren't announced
          {...(tip === hoverTip ? { 'data-explain': 'true' } : { role: 'status', 'aria-live': 'polite' })}
        >
          <span className={styles.boltName}>Bolt</span>
          <span className={styles.boltText}>{tip.text}</span>
          <button
            type="button"
            className={styles.boltClose}
            onClick={() => {
              setDismissed((d) => [...d, tip.id].slice(-40));
              hold(false);
            }}
            aria-label="Hide this tip"
          >
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
