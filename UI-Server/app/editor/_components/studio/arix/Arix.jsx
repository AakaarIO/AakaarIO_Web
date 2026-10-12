'use client';

// Arix — the canvas's frontend-agent mascot: the real 3D AakaarIO fox
// (components/mascots, via arixStage.js) on a transparent strip floating in
// the canvas's bottom-right corner, on the same line as the floating bottom
// bar (which ends before this corner, see --chrome-arix) and left of the Pro
// Design panel when it's open (--chrome-right).
//
//  • Lives his own life: strolls, sketches, sips coffee, sits with his
//    laptop, skateboards… (arixStage.js); types on his laptop while the AI
//    works, cheers when a change lands, naps when you step away and wakes
//    up when you're back.
//  • Guides: a speech bubble with the single most useful thing right now
//    (useArixGuide) — often something he noticed about your design, with a
//    one-click fix. Hover keeps it open; it hides itself otherwise.
//  • Click him (or focus + Enter) to open the chat bar. Hovering or chatting
//    makes him stop and listen, so he's easy to click.
//  • The strip is click-through; only a hit area that follows him each frame
//    (positioned straight from the render loop, no React renders) takes
//    clicks, so the canvas behind keeps working.
//  • No WebGL → the flat SVG fox stands in, same guidance minus the 3D life.
//  • Another part of the editor can open the chat by setting ui.arixChat.
//  • /settings: turning Arix off hides the fox (no 3D loads) but his chat
//    still opens from "Ask Arix"; his idle activities can be turned off on
//    their own; "Reduce motion" rebuilds him in his calm mode.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X, Lightbulb, Sparkles, Loader2, CheckCircle2 } from 'lucide-react';
import { ArixFox } from './ArixFox';
import { ArixChat } from './ArixChat';
import { useArixGuide } from './useArixGuide';
import { useEditorActions } from '../actions';
import { useEditorStore } from '../../../_store/editorStore';
import { checkDesign, applyDesignFixes } from '../../../_lib/designQA';
import { cx } from '../ui';
import styles from './arix.module.css';
import { useUserSettings, prefersReducedMotion } from '@/lib/userSettings';

// The fox's on-screen height follows the strip height (~0.8 × STRIP_H).
const STRIP_W = 260;
const STRIP_H = 92;
const HIT_W = 48;
const BUBBLE_W = 252;
const BOTTOM = 12; // same baseline as the floating quick-tools bar (--chrome-gap)
const TIPS_KEY = 'aakaario:arix:tips';

const KIND = {
  tip: { Icon: Lightbulb, label: 'Tip' },
  insight: { Icon: Sparkles, label: 'Noticed' },
  status: { Icon: Loader2, label: 'Working', spin: true },
  done: { Icon: CheckCircle2, label: 'Done' },
};
const ACTION_LABEL = {
  'fix-one': 'Fix it',
  'fix-page': 'Fix them',
  'show-issues': 'Show me',
  align: 'Snap them',
  templates: 'Open templates',
  shortcuts: 'Show shortcuts',
  chat: 'Ask Arix',
  review: 'Review now',
  undo: 'Undo',
};

// "Press [Ctrl] [D]" → text with keycaps.
function Rich({ text }) {
  return String(text)
    .split(/(\[[^\]]+\])/)
    .map((part, i) =>
      /^\[[^\]]+\]$/.test(part) ? (
        <kbd key={i} className="inline-block min-w-[18px] px-1 mx-px text-center text-[10.5px] font-semibold leading-[16px] rounded border border-[var(--s-border)] border-b-2 bg-[var(--s-raised)] text-[var(--s-text)] font-sans">
          {part.slice(1, -1)}
        </kbd>
      ) : (
        <React.Fragment key={i}>{part}</React.Fragment>
      ),
    );
}

// Chat placement shared by the mascot and the chat-only (Arix off) view.
const chatStyle = {
  right: 'var(--chrome-right)',
  bottom: BOTTOM + STRIP_H + 4,
  // capped so the chat's top never slides under the floating top bar (or
  // the format bar below it) on short screens
  maxHeight: `calc(100% - var(--chrome-top) - 52px - ${BOTTOM + STRIP_H + 4}px)`,
};

export function Arix() {
  const settings = useUserSettings();
  if (!settings.arix) return <ArixChatOnly />;
  return <ArixMascot routineOn={settings.arixRoutine} calm={settings.reduceMotion} />;
}

// Arix turned off in /settings: no fox, but "Ask Arix" still opens his chat.
function ArixChatOnly() {
  const chatOpen = useEditorStore((s) => !!s.ui.arixChat);
  const setUI = useEditorStore((s) => s.setUI);
  const closeChat = useCallback(() => setUI({ arixChat: false }), [setUI]);
  return chatOpen ? <ArixChat style={chatStyle} onClose={closeChat} /> : null;
}

function ArixMascot({ routineOn, calm }) {
  // Pulled out by name (the actions object also carries scrollRef — see ArixChat).
  const { isTyping, elements, select, alignTo, undo, patchElements, setShortcutsOpen } = useEditorActions();
  const chatOpen = useEditorStore((s) => !!s.ui.arixChat);
  const setUI = useEditorStore((s) => s.setUI);
  const hostRef = useRef(null);
  const hitRef = useRef(null);
  const bubbleRef = useRef(null);
  const zzRef = useRef(null);
  const stageRef = useRef(null);
  const routineRef = useRef(routineOn); // latest "idle activities" setting
  const [fallback, setFallback] = useState(false);
  const [hover, setHover] = useState(false);
  const [tipsOn, setTipsOn] = useState(true);
  const [bubble, setBubble] = useState(null);
  const [bubbleHover, setBubbleHover] = useState(false);
  const [activity, setActivity] = useState(null);

  const tip = useArixGuide({ enabled: tipsOn && !chatOpen });
  const tipRef = useRef(tip);

  // Boot the 3D stage (lazy chunk). Positions the hit area, bubble tail and
  // nap "Zz" from the render loop so following the fox never re-renders React.
  useEffect(() => {
    let disposed = false;
    const reduced = prefersReducedMotion(); // system setting or /settings
    const t = setTimeout(() => setTipsOn(readTips()), 0);
    import('./arixStage')
      .then(({ createArixStage }) => {
        if (disposed || !hostRef.current) return;
        try {
          stageRef.current = createArixStage(hostRef.current, {
            reducedMotion: reduced,
            onActivity: setActivity,
            onFrame: (px) => {
              if (hitRef.current) hitRef.current.style.left = `${Math.round(px - HIT_W / 2)}px`;
              if (zzRef.current) zzRef.current.style.left = `${Math.round(px + 6)}px`;
              const b = bubbleRef.current;
              if (b) {
                const left = Math.max(STRIP_W - BUBBLE_W - 110, Math.min(STRIP_W - BUBBLE_W, px - BUBBLE_W / 2));
                b.style.left = `${left}px`;
                b.style.setProperty('--tail', `${Math.max(18, Math.min(BUBBLE_W - 18, px - left))}px`);
              }
            },
          });
          stageRef.current.setRoutine(routineRef.current);
        } catch (err) {
          console.warn('[arix] 3D mascot unavailable, using the flat fox:', err);
          setFallback(true);
        }
      })
      .catch(() => setFallback(true));
    return () => {
      disposed = true;
      clearTimeout(t);
      stageRef.current?.dispose();
      stageRef.current = null;
    };
  }, [calm]); // rebuilt when "Reduce motion" changes in /settings

  // Idle activities on/off (/settings). A freshly built stage picks the
  // current value up from routineRef as soon as it exists.
  useEffect(() => {
    routineRef.current = routineOn;
    stageRef.current?.setRoutine(routineOn);
  }, [routineOn]);

  // Any input wakes him if he's napping (and keeps him awake).
  useEffect(() => {
    const poke = () => stageRef.current?.poke();
    const opts = { passive: true, capture: true };
    window.addEventListener('pointerdown', poke, opts);
    window.addEventListener('keydown', poke, opts);
    window.addEventListener('wheel', poke, opts);
    return () => {
      window.removeEventListener('pointerdown', poke, opts);
      window.removeEventListener('keydown', poke, opts);
      window.removeEventListener('wheel', poke, opts);
    };
  }, []);

  // Stop and listen while hovered or chatting; mirror the AI's state.
  useEffect(() => {
    stageRef.current?.setPaused(hover || chatOpen);
  }, [hover, chatOpen]);
  useEffect(() => {
    stageRef.current?.setMood(isTyping ? 'thinking' : 'idle');
  }, [isTyping]);

  // Speech bubble: pop on each new tip. Keyed on the tip's id; the ref
  // carries the latest tip object into the effect.
  useEffect(() => {
    tipRef.current = tip;
  });
  const tipId = tip?.id;
  useEffect(() => {
    const cur = tipRef.current;
    if (!tipId || !cur) return undefined;
    const show = setTimeout(() => {
      setBubble(cur);
      if (cur.kind === 'done') stageRef.current?.setMood('happy');
    }, 0);
    return () => clearTimeout(show);
  }, [tipId]);

  // …and hide it after its time, unless the pointer is on it.
  useEffect(() => {
    if (!bubble || bubbleHover) return undefined;
    const t = setTimeout(() => setBubble((b) => (b === bubble ? null : b)), bubble.ttl || 7000);
    return () => clearTimeout(t);
  }, [bubble, bubbleHover]);

  const say = (text, extra = {}) => setBubble({ id: `ack-${Date.now()}`, kind: 'done', text, ttl: 6000, ...extra });

  // One-click actions from the bubble.
  const runAction = (b) => {
    switch (b.action) {
      case 'fix-one':
        patchElements({ [b.issue.id]: b.issue.fix });
        return say('Fixed. Still not right? [Ctrl] [Z] puts it back.', { action: 'undo', undoSteps: 1 });
      case 'fix-page': {
        const issues = checkDesign(elements);
        const { elements: next } = applyDesignFixes(elements, issues);
        const map = {};
        next.forEach((el, i) => {
          if (el !== elements[i]) map[el.id] = el;
        });
        const n = Object.keys(map).length;
        if (!n) return say('Nothing left that I can fix safely — the rest needs a designer’s eye.');
        patchElements(map);
        const left = checkDesign(next).filter((i) => i.severity !== 'info');
        return say(`Fixed ${n} issue${n === 1 ? '' : 's'}.${left.length ? ` ${left.length} need${left.length === 1 ? 's' : ''} your call — I’ve selected ${left.length === 1 ? 'it' : 'them'}.` : ' The page passes the design check now.'}`, { action: 'undo', undoSteps: 1, select: left.map((i) => i.id).filter(Boolean) });
      }
      case 'show-issues': {
        const ids = [...new Set(checkDesign(elements).map((i) => i.id).filter(Boolean))];
        select(ids);
        return setBubble(null);
      }
      case 'review': {
        const issues = checkDesign(elements).filter((i) => i.severity !== 'info');
        if (!issues.length) return say('Design check passed — contrast, text fit, frames, overlaps and button sizes all look good.');
        select([...new Set(issues.map((i) => i.id).filter(Boolean))]);
        return setBubble({ id: `review-${Date.now()}`, kind: 'insight', text: `${issues.length} issue${issues.length === 1 ? '' : 's'} found — I’ve selected ${issues.length === 1 ? 'it' : 'them'}. ${issues[0].message}.`, action: issues.some((i) => i.fix) ? 'fix-page' : null, ttl: 14000 });
      }
      case 'align':
        alignTo(b.align);
        return say('Snapped into line.', { action: 'undo', undoSteps: 1 });
      case 'templates':
        setUI({ railTab: 'design', flyoutOpen: true, flyoutView: null });
        return setBubble(null);
      case 'shortcuts':
        setShortcutsOpen(true);
        return setBubble(null);
      case 'undo':
        for (let i = 0; i < (b.undoSteps || 1); i += 1) undo();
        return say('Undone.');
      case 'chat':
      default:
        setBubble(null);
        return setUI({ arixChat: true });
    }
  };

  // A fix that leaves issues selects them, after the bubble has updated.
  const selectAfter = bubble?.select;
  useEffect(() => {
    if (selectAfter?.length) select(selectAfter);
  }, [selectAfter]);

  const openChat = () => {
    setBubble(null);
    if (!chatOpen) stageRef.current?.wave();
    setUI({ arixChat: !chatOpen });
  };
  const closeChat = useCallback(() => setUI({ arixChat: false }), [setUI]);
  const toggleTips = () => {
    setTipsOn((v) => {
      try {
        localStorage.setItem(TIPS_KEY, JSON.stringify(!v));
      } catch {
        /* storage blocked */
      }
      return !v;
    });
  };

  const kind = KIND[bubble?.kind] || KIND.tip;
  const napping = activity?.id === 'nap';

  return (
    <>
      {/* The strip: bottom-right of the visible canvas. Click-through except
          for the fox's own hit area and the bubble. */}
      <div className="absolute z-[46] pointer-events-none" style={{ right: 'var(--chrome-right)', bottom: BOTTOM, width: STRIP_W, height: STRIP_H }}>
        <div ref={hostRef} className="absolute inset-0" />

        {fallback && (
          <div className="absolute bottom-0" style={{ right: 16 }}>
            <ArixFox size={64} mood={isTyping ? 'thinking' : 'idle'} />
          </div>
        )}

        {napping && !chatOpen && (
          <span ref={zzRef} aria-hidden="true" className={styles.zz}>
            <span>z</span>
            <span>z</span>
            <span>Z</span>
          </span>
        )}

        {bubble && !chatOpen && (
          <div
            ref={bubbleRef}
            role="status"
            aria-live="polite"
            onMouseEnter={() => setBubbleHover(true)}
            onMouseLeave={() => setBubbleHover(false)}
            className={cx('absolute rounded-2xl border border-[var(--s-border)] bg-[var(--s-pop)] shadow-[var(--s-shadow)] pointer-events-auto', styles.pop, styles.bubble)}
            style={{ width: BUBBLE_W, bottom: STRIP_H - 2, ...(fallback ? { right: 0 } : { left: STRIP_W - BUBBLE_W }) }}
          >
            <div className="px-3 pt-2.5 pb-3">
              <div className="flex items-center gap-1.5 mb-1">
                <span className={cx('flex items-center justify-center w-[18px] h-[18px] rounded-md', bubble.kind === 'insight' ? 'bg-[var(--s-active)] text-[var(--s-accent)]' : bubble.kind === 'done' ? 'bg-[color-mix(in_srgb,#22c55e_14%,transparent)] text-[#16a34a]' : 'bg-[var(--s-hover)] text-[var(--s-muted)]')}>
                  <kind.Icon size={11} strokeWidth={2.4} className={kind.spin ? 'animate-spin' : ''} />
                </span>
                <span className="text-[11px] font-bold text-[var(--s-text)]">Arix</span>
                <span className="text-[10.5px] text-[var(--s-faint)]">· {kind.label}</span>
                <button type="button" title="Dismiss" onClick={() => setBubble(null)} className="ml-auto -mr-1 p-0.5 rounded text-[var(--s-faint)] hover:text-[var(--s-text)] hover:bg-[var(--s-hover)]">
                  <X size={13} />
                </button>
              </div>
              <p className="text-[12.5px] leading-[1.5] text-[var(--s-text)]">
                <Rich text={bubble.text} />
              </p>
              {bubble.action && ACTION_LABEL[bubble.action] && (
                <div className="flex items-center gap-1.5 mt-2.5">
                  <button type="button" onClick={() => runAction(bubble)} className="px-2.5 py-1 rounded-lg text-[11.5px] font-semibold bg-[var(--s-accent)] text-white hover:brightness-105 active:scale-[0.97] transition">
                    {ACTION_LABEL[bubble.action]}
                  </button>
                  {bubble.kind !== 'done' && (
                    <button type="button" onClick={() => setBubble(null)} className="px-2 py-1 rounded-lg text-[11.5px] font-medium text-[var(--s-muted)] hover:text-[var(--s-text)] hover:bg-[var(--s-hover)]">
                      Not now
                    </button>
                  )}
                </div>
              )}
            </div>
            {/* time left before it hides; pauses while hovered */}
            {bubble.kind !== 'status' && (
              <span
                key={bubble.id}
                aria-hidden="true"
                className={styles.timer}
                style={{ animationDuration: `${bubble.ttl || 7000}ms`, animationPlayState: bubbleHover ? 'paused' : 'running' }}
              />
            )}
          </div>
        )}

        {/* Hit area that follows the fox. */}
        <button
          ref={hitRef}
          type="button"
          aria-label={chatOpen ? 'Close chat with Arix' : `Arix, your frontend agent${activity ? ` — ${activity.label.toLowerCase()}` : ''}. Click to chat`}
          aria-expanded={chatOpen}
          title={chatOpen ? 'Close chat' : `${activity?.label ? `${activity.label} · ` : ''}Chat with Arix`}
          onClick={openChat}
          onMouseDown={(e) => e.stopPropagation()}
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
          className="absolute bottom-0 rounded-[40px] pointer-events-auto cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--s-accent)]"
          style={fallback ? { right: 16, width: 64, height: 64 } : { left: 0, width: HIT_W, height: STRIP_H - 8 }}
        />
      </div>

      {chatOpen && (
        <ArixChat
          style={chatStyle}
          onClose={closeChat}
          tipsOn={tipsOn}
          onToggleTips={toggleTips}
        />
      )}
    </>
  );
}

function readTips() {
  try {
    return JSON.parse(localStorage.getItem(TIPS_KEY) ?? 'true') !== false;
  } catch {
    return true;
  }
}
