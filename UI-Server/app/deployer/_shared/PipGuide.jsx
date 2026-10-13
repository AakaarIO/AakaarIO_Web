'use client';

// Pip — the AakaarIO penguin, sitting on the top-right corner of Deployer.io's
// deploy box the way Bolt sits on the builder's prompt box (same 3D stage,
// boltStage.js, with the penguin mascot).
//
//  • Says the one useful thing for right now: what the chosen source is
//    missing, what the pre-flight check found, what the picked environment
//    means, what the running deployment is doing (queued → building →
//    verifying), and the result — or, when the engine is down, how to bring
//    it back.
//  • Reacts: reads your files while they're checked, works on the laptop
//    while a deployment runs, cheers when it goes live, looks worried when it
//    fails, nods when a check passes, waves when you hover him.
//  • Hover something worth a sentence and he explains it (pipExplain.js) —
//    once per kind of thing per visit, looking and pointing at it.
//  • Left alone: rests, waddles along the box's top edge, works on the
//    laptop, does jumping jacks, listens to music (♪ notes float over him),
//    skates along the edge and back.
//  • Click him for another tip; × hides the current bubble, and so does
//    moving the pointer off him (instantly; onto the bubble keeps it).
//
// /settings turns him off (nothing loads), or just his explanations or idle
// activities; "Reduce motion" rebuilds him calm. Hidden on narrow screens.
// Uses the builder's Bolt styles (prompt-entry.module.css), so the bubble,
// notes and click area look and behave the same.

import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import pe from '../../prompt-entry/prompt-entry.module.css';
import s from '../deployer.module.css';
import d from './domains.module.css';
import { explain } from './pipExplain';
import { useUserSettings, prefersReducedMotion } from '@/lib/userSettings';

const W = 280;
// Taller than Bolt's canvas (100px): Pip stands, jumps and skates, and his
// head + headphones need room above the box. Same scale as Bolt, same seat
// line on the box edge — only the headroom grows.
const H = 150;
// boltStage's VIEW_TOP / VIEW_BOTTOM (not imported: that would pull Three.js
// into the page's main bundle — the stage itself loads lazily).
const VIEW_TOP = 2.05;
const VIEW_BOTTOM = -0.32;
const BOLT_SCALE = 100 / (VIEW_TOP - VIEW_BOTTOM); // CSS px per world unit
const PIP_VIEW_TOP = VIEW_BOTTOM + H / BOLT_SCALE;
const SEAT = Math.floor(PIP_VIEW_TOP * BOLT_SCALE); // canvas px from its top to the box edge
const HOME = 56;
const MAX_STROLL = 150;
const SHOW_FOR = 9000;
const HOVER_DELAY = 600;
const HOVER_LINGER = 900;
const readTime = (text) => Math.min(7000, Math.max(2500, String(text).length * 55));
const AFTER_HOLD = 4000; // ms at least a tip stays after the pointer leaves it
const HOVER_GAP = 6000;
const explained = new Set();

const RUNNING = {
  QUEUED: 'Queued — your deployment starts in a moment…',
  BUILDING: 'Building and packaging your files…',
  VERIFYING: 'Checking the new version before it goes live — your current site stays up meanwhile.',
  ROLLING_BACK: 'Rolling back — re-checking that release before it goes live again…',
};
const EMPTY = {
  canvas: 'No canvas design here yet — design a page in Canvas.io, or switch to “Upload folder”.',
  code: 'No code workspace for this project yet — build one in Code, or upload a folder.',
  folder: 'Drop a folder on the box, or pick one. Or import a .zip or GitHub repo from the sidebar.',
};
const ENV_NOTES = {
  preview: 'Preview — a private test link. Perfect for checking a change.',
  staging: 'Staging — test it here before it goes public.',
  production: 'Production — what your visitors see. I’ll ask before publishing.',
};
const EXTRA_TIPS = [
  'Tip: deploy to Preview first — it gets its own link, and nothing public changes.',
  'Tip: every release stays available. In the history on the right you can roll back in one click.',
  'Tip: Ctrl + Enter deploys from anywhere on this page.',
  'Tip: connect your own domain below once production is live — I’ll show the DNS records.',
  'Tip: secrets like API keys are blocked before anything goes live — keep them in .env files.',
];

export default function PipGuide(props) {
  const settings = useUserSettings();
  if (!settings.pip) return null;
  return <Pip {...props} explainOn={settings.pipExplain} routineOn={settings.pipRoutine} calm={settings.reduceMotion} />;
}

function Pip({ fatal, sourceKind, hasFiles, analysis, analyzing, env, current, running, hidden, explainOn, routineOn, calm }) {
  const hostRef = useRef(null);
  const stageRef = useRef(null);
  const rootRef = useRef(null);
  const hitRef = useRef(null);
  const notesRef = useRef(null);
  const robotX = useRef(W - HOME);
  const [ready, setReady] = useState(false);
  const [activity, setActivity] = useState(null);
  const [dismissed, setDismissed] = useState([]); // tip ids hidden (× or moving off Pip)
  const [expired, setExpired] = useState(null);
  const [hoverTip, setHoverTip] = useState(null);
  const [extra, setExtra] = useState(null);
  const [event, setEvent] = useState(null); // a result to announce: { id, text }
  const [envNote, setEnvNote] = useState(null);
  const extraIndex = useRef(0);
  const [held, setHeld] = useState(false);
  const heldRef = useRef(false);
  const hold = (v) => {
    heldRef.current = v;
    setHeld(v);
  };
  // (If the pointer was on it, wait AFTER_HOLD more after it leaves, so a
  // tip never vanishes the moment you move away; coming back waits again.)
  // (A useCallback, not a ref: dev hot-reload refreshes callbacks on every
  // edit but keeps refs, which once left an old copy of this running.)
  const whenFree = useCallback((fn) => {
    let waited = false;
    const attempt = () => {
      if (heldRef.current) {
        waited = true;
        setTimeout(attempt, 400);
      } else if (waited) {
        waited = false;
        setTimeout(attempt, AFTER_HOLD);
      } else fn();
    };
    attempt();
  }, []);

  // Boot the 3D stage with the penguin (lazy chunk; no WebGL → no Pip).
  useEffect(() => {
    let disposed = false;
    const reduced = prefersReducedMotion();
    import('../../prompt-entry/_components/boltStage')
      .then(({ createBoltStage }) => {
        if (disposed || !hostRef.current) return;
        try {
          stageRef.current = createBoltStage(hostRef.current, {
            species: 'penguin',
            viewTop: PIP_VIEW_TOP,
            // his own idle routine: Bolt's, plus jumping jacks and skating
            routine: ['rest', 'stroll', 'laptop', 'jacks', 'rest', 'music', 'skate', 'rest'],
            reducedMotion: reduced,
            homeFromRight: HOME,
            onActivity: setActivity,
            onFrame: (px) => {
              robotX.current = px;
              if (hitRef.current) hitRef.current.style.left = `${Math.round(px - 26)}px`;
              if (notesRef.current) notesRef.current.style.left = `${Math.round(px + 4)}px`;
            },
          });
          setReady(true);
          setTimeout(() => stageRef.current?.react('wave'), 700);
        } catch (err) {
          console.warn('[pip] 3D penguin unavailable:', err);
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      stageRef.current?.dispose();
      stageRef.current = null;
    };
  }, [calm]);

  useEffect(() => {
    stageRef.current?.setRoutine(routineOn);
  }, [routineOn, ready, calm]);

  // Stroll room: up to the last source tab (when there are tabs), at most MAX_STROLL.
  useEffect(() => {
    const root = rootRef.current;
    const box = root?.parentElement;
    if (!ready || !box) return undefined;
    const measure = () => {
      const tabs = box.previousElementSibling?.lastElementChild?.getBoundingClientRect();
      const home = root.getBoundingClientRect().right - HOME;
      const room = tabs ? home - tabs.right - 40 : MAX_STROLL;
      stageRef.current?.setWalkRoom(Math.max(0, Math.min(MAX_STROLL, room)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    return () => ro.disconnect();
  }, [ready, calm]);

  // Mood follows the deployment.
  const failedNow = current?.status === 'FAILED';
  useEffect(() => {
    stageRef.current?.setState(running ? 'thinking' : fatal || failedNow ? 'error' : analyzing ? 'typing' : 'idle');
  }, [running, fatal, failedNow, analyzing, ready]);

  // Results: cheer when it goes live, worry when it fails.
  const prevStatus = useRef(current?.status);
  const prevId = useRef(current?.id);
  useEffect(() => {
    const st = current?.status;
    const sameRun = current?.id && current.id === prevId.current;
    const was = prevStatus.current;
    prevStatus.current = st;
    prevId.current = current?.id;
    if (!sameRun || !st || st === was) return undefined;
    let next = null;
    if (st === 'LIVE') {
      stageRef.current?.react('cheer');
      next = { id: `live-${current.id}`, text: `It’s live on ${current.env}! 🎉 Open the link to see it${current.env === 'production' ? ' — and connect your own domain below' : ''}.` };
    } else if (st === 'FAILED') {
      stageRef.current?.react('surprised');
      next = { id: `failed-${current.id}`, text: `That one didn’t go live${current.error?.message ? `: ${current.error.message.replace(/\.$/, '')}` : ''}. The log shows why — your previous version is still up.` };
    } else if (st === 'CANCELLED') {
      next = { id: `cancel-${current.id}`, text: 'Cancelled — nothing changed on your live site.' };
    }
    if (!next) return undefined;
    const show = setTimeout(() => setEvent(next), 0);
    const hide = setTimeout(() => whenFree(() => setEvent((e) => (e?.id === next.id ? null : e))), 12000);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [current?.id, current?.status, current?.env, current?.error?.message]);

  // The check passed → a nod; blockers → a worried look.
  const prevOk = useRef(analysis?.ok);
  useEffect(() => {
    if (analysis?.ok && prevOk.current === false) stageRef.current?.react('nod');
    if (analysis && !analysis.ok && prevOk.current !== false) stageRef.current?.react('surprised');
    prevOk.current = analysis ? analysis.ok : undefined;
  }, [analysis]);

  // Environment switch → what it means.
  const prevEnv = useRef(env);
  useEffect(() => {
    if (env === prevEnv.current) return undefined;
    prevEnv.current = env;
    stageRef.current?.react('nod');
    const show = setTimeout(() => setEnvNote({ id: `env-${env}-${Date.now()}`, text: ENV_NOTES[env] }), 0);
    const hide = setTimeout(() => whenFree(() => setEnvNote(null)), 5500);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [env]);

  // Hover explanations (mouse / pen), once per kind of thing.
  const ctxRef = useRef(null);
  useEffect(() => {
    ctxRef.current = { s, pe, d, env, hasFiles, analysisOk: !!analysis?.ok, busy: running, talking: !!(extra || event) }; // while a tip you asked for (or a result) is up, hovering doesn't replace it
  });
  useEffect(() => {
    if (!ready || hidden || !explainOn) return undefined;
    let showT = 0;
    let clearT = 0;
    let lastTarget = null;
    let showing = null;
    let showingText = '';
    let lastShownAt = 0;
    const stop = () => {
      clearTimeout(showT);
      clearTimeout(clearT);
      if (!showing) return;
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
      if (e.pointerType === 'touch' || e.target === lastTarget) return undefined;
      lastTarget = e.target;
      const c = ctxRef.current;
      if (rootRef.current?.contains(e.target)) {
        clearTimeout(showT);
        return undefined;
      }
      if (!c || c.busy || c.talking) return stop();
      const found = explain(e.target, c);
      if (!found) return stop();
      clearTimeout(clearT);
      if (found.id === showing) return undefined;
      clearTimeout(showT);
      if (explained.has(found.id)) return stop();
      const t = e.target;
      showT = setTimeout(() => {
        const now = Date.now();
        if (now - lastShownAt < HOVER_GAP || !t.isConnected) return;
        explained.add(found.id);
        showing = found.id;
        showingText = found.text;
        lastShownAt = now;
        setHoverTip({ id: `hover-${found.id}`, text: found.text });
        const box = (t.closest('button, a, [role], label, li, section, table') || t).getBoundingClientRect();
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

  // What to say, most important first. Everything that applies right now is
  // listed (so moving off Pip can silence all of it); the first one shows.
  const blocker = analysis && !analysis.ok ? analysis.blockers?.[0] || analysis.error : null;
  const candidates = [];
  if (fatal?.code === 'NOT_INSTALLED') candidates.push({ id: 'fatal-ni', text: 'The API server needs a restart to load the deploy engine — Ctrl+C in its terminal, then start it again. I’ll notice by myself.' });
  else if (fatal?.code === 'OFFLINE') candidates.push({ id: 'fatal-off', text: 'I can’t reach the API server. Start it and I’ll reconnect on my own.' });
  else if (fatal?.code === 'SIGNED_OUT') candidates.push({ id: 'fatal-so', text: 'Sign in and I’ll show your projects and deployments.' });
  if (running && current) candidates.push({ id: `run-${current.id}-${current.status}`, text: RUNNING[current.status] || 'Working on it…' });
  if (event) candidates.push(event);
  if (extra) candidates.push(extra); // what you asked for (clicking Pip) beats a hover explanation
  if (hoverTip) candidates.push(hoverTip);
  if (envNote) candidates.push(envNote);
  if (!hasFiles) candidates.push({ id: `empty-${sourceKind}`, text: EMPTY[sourceKind] || EMPTY.folder });
  else if (analyzing) candidates.push({ id: 'checking', text: 'Checking your files…' });
  else if (blocker) candidates.push({ id: `block-${blocker.code || 'x'}`, text: `One thing to fix first: ${String(blocker.message || '').replace(/\.$/, '')}.` });
  else if (analysis?.ok) candidates.push({ id: `ready-${env}`, text: env === 'production' ? 'All checks passed. Production is public — I’ll ask you to confirm.' : `All checks passed! Press Deploy to put it on ${env}.` });
  else candidates.push({ id: 'hello', text: 'Hi, I’m Pip! I’ll get your site online — pick what to deploy and where.' });
  const tip = candidates[0];

  // Pointer moves off Pip (and not onto his bubble): the bubble goes at once,
  // with everything queued behind it — it comes back only for something new.
  const leave = (e) => {
    hold(false);
    if (e?.relatedTarget instanceof Node && rootRef.current?.contains(e.relatedTarget)) return;
    setExtra(null);
    setDismissed((d) => [...new Set([...d, ...candidates.map((c) => c.id)])].slice(-40));
  };

  // Every bubble stays up long enough to read (longer text, longer time),
  // never hides while the pointer is on it or on Pip, and after you leave it
  // still gets whatever reading time it hadn't had yet (at least AFTER_HOLD).
  const shownAt = useRef(0);
  useEffect(() => {
    shownAt.current = Date.now();
  }, [tip?.id]);
  const heldBefore = useRef(false);
  const sticky = tip?.id?.startsWith('run-') || tip?.id?.startsWith('fatal-');
  useEffect(() => {
    const justLeft = heldBefore.current && !held;
    heldBefore.current = held;
    if (!tip || sticky || held) return undefined;
    const life = tip.id.startsWith('extra-') ? Math.max(20000, readTime(tip.text) + 12000) : Math.max(SHOW_FOR, readTime(tip.text) + 4000);
    const wait = Math.max(justLeft ? AFTER_HOLD : 1500, life - (Date.now() - shownAt.current));
    const t = setTimeout(() => setExpired(tip.id), wait);
    return () => clearTimeout(t);
  }, [tip?.id, tip?.text, held, sticky]);

  const speaking = ready && !hidden && tip && !dismissed.includes(tip.id) && expired !== tip.id;

  const nextTip = () => {
    const text = EXTRA_TIPS[extraIndex.current % EXTRA_TIPS.length];
    extraIndex.current += 1;
    const id = `extra-${extraIndex.current}`;
    setExtra({ id, text });
    stageRef.current?.react('nod');
    // a tip you asked for stays a good while (× hides it sooner)
    setTimeout(() => whenFree(() => setExtra((e) => (e?.id === id ? null : e))), Math.max(20000, readTime(text) + 12000));
  };

  return (
    <div ref={rootRef} className={pe.bolt} data-hidden={hidden || !ready ? 'true' : undefined} style={{ width: W, height: H, top: -SEAT }}>
      <div ref={hostRef} className={pe.boltCanvas} />
      {activity === 'music' && (
        <span ref={notesRef} className={pe.boltNotes} aria-hidden="true">
          <span>♪</span>
          <span>♫</span>
          <span>♪</span>
        </span>
      )}
      <button
        ref={hitRef}
        type="button"
        className={pe.boltHit}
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
        aria-label="Pip, your deploy guide — click for a tip"
        title="Pip — click for a tip"
      />
      {speaking && (
        <div
          key={tip.id}
          className={pe.boltBubble}
          onMouseEnter={() => hold(true)}
          onMouseLeave={leave}
          {...(tip === hoverTip ? { 'data-explain': 'true' } : { role: 'status', 'aria-live': 'polite' })}
        >
          <span className={pe.boltName}>Pip</span>
          <span className={pe.boltText}>{tip.text}</span>
          <button
            type="button"
            className={pe.boltClose}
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
