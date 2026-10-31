'use client';

// Arix's chat bar (opened by clicking the fox). Same conversation and
// backend as the rest of the editor's AI (useAIChat).
//
//  • While working: a "Thinking…" indicator, or — for a whole page — a
//    Research → Plan → Build progress tracker.
//  • Each reply lists what Arix actually did (edits, page, tools) and offers
//    Undo, which reverses exactly that change (the reply records how many
//    undo steps it took).
//  • Suggestions follow the selection: nothing selected → page-level ideas;
//    text, a button or several items selected → actions for those.
//  • A built page shows the design direction Arix chose (brief, style,
//    fonts, corners, motion, why) and the design-check result. The check is
//    computed from the design data, so it is labelled "design check", never
//    a visual inspection.

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Send, X, Lightbulb, LightbulbOff, Check, AlertCircle, Undo2, Search, LayoutList, Hammer, Palette, ShieldCheck } from 'lucide-react';
import { useEditorActions } from '../actions';
import { cx } from '../ui';
import studio from '../studio.module.css';
import styles from './arix.module.css';
import { ArixFox } from './ArixFox';

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

// --- context-aware suggestions ----------------------------------------------
function suggestionsFor(selection) {
  if (selection.length > 1) return ['Align these to the left', 'Group these', 'Make these the same width', 'Distribute them evenly'];
  if (selection.length === 1) {
    const t = selection[0].type;
    if (t === 'text') return ['Make this bolder and larger', 'Rewrite this to sound more premium', 'Use the brand colour here'];
    if (t === 'button') return ['Make this button stand out', 'Change the label to “Get started”', 'Duplicate this button'];
    if (t === 'image') return ['Round the corners', 'Add a soft shadow', 'Bring this to the front'];
    return ['Centre this in its frame', 'Add auto layout', 'Duplicate this'];
  }
  return ['Create a landing page for my coffee shop', 'Review my design', 'Fix design issues on this page', 'Add a pricing section', 'Zoom to fit everything'];
}

// --- Research → Plan → Build -------------------------------------------------
const PAGE_STEPS = [
  { label: 'Researching references', Icon: Search, until: 7 },
  { label: 'Setting direction & writing copy', Icon: LayoutList, until: 15 },
  { label: 'Building & design-checking', Icon: Hammer, until: Infinity },
];

function PageProgress() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const active = PAGE_STEPS.findIndex((s) => seconds < s.until);
  return (
    <ol className="space-y-1.5" aria-live="polite">
      {PAGE_STEPS.map(({ label, Icon }, i) => {
        const state = i < active ? 'done' : i === active ? 'active' : 'todo';
        return (
          <li key={label} className={cx('flex items-center gap-2 text-[12.5px]', state === 'todo' ? 'text-[var(--s-faint)]' : 'text-[var(--s-text)]')}>
            <span
              className={cx(
                'flex items-center justify-center w-5 h-5 rounded-full shrink-0',
                state === 'done' ? 'bg-[var(--s-accent)] text-white' : state === 'active' ? 'bg-[var(--s-active)] text-[var(--s-accent)]' : 'bg-[var(--s-hover)]',
              )}
            >
              {state === 'done' ? <Check size={11} strokeWidth={3} /> : <Icon size={11} className={state === 'active' ? 'animate-pulse' : ''} />}
            </span>
            {label}
            {state === 'active' && <span className="ml-auto tabular-nums text-[11px] text-[var(--s-faint)]">{seconds}s</span>}
          </li>
        );
      })}
    </ol>
  );
}

function Thinking() {
  return (
    <span className="flex items-center gap-2 text-[12.5px] text-[var(--s-muted)]">
      <span className="flex gap-1">
        {[0, 1, 2].map((i) => (
          <span key={i} className="w-1.5 h-1.5 rounded-full bg-[var(--s-accent)] animate-bounce" style={{ animationDelay: `${i * 120}ms` }} />
        ))}
      </span>
      Thinking…
    </span>
  );
}

// --- what Arix did ------------------------------------------------------------
function WorkLog({ done, undoSteps, undone, onUndo }) {
  return (
    <span className="block mt-2.5 pt-2 border-t border-[var(--s-border)]">
      <span className="block space-y-1">
        {done.map((d, i) => (
          <span key={i} className={cx('flex items-center gap-1.5 text-[12px]', d.ok ? 'text-[var(--s-muted)]' : 'text-[#ef4444]')}>
            {d.ok ? <Check size={12} className="text-[#22c55e] shrink-0" /> : <AlertCircle size={12} className="shrink-0" />}
            <span className="truncate" title={d.label}>{d.label}</span>
          </span>
        ))}
      </span>
      {done.some((d) => d.detail?.length) && (
        <ul className="mt-1.5 ml-[18px] space-y-0.5 list-disc text-[11.5px] text-[var(--s-faint)]">
          {done.flatMap((d) => d.detail || []).slice(0, 8).map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      )}
      {undoSteps > 0 && (
        <button
          type="button"
          disabled={undone}
          onClick={onUndo}
          className="inline-flex items-center gap-1 mt-2 px-2 py-1 rounded-lg text-[11.5px] font-semibold border border-[var(--s-border)] hover:bg-[var(--s-hover)] disabled:opacity-50 disabled:hover:bg-transparent"
        >
          <Undo2 size={12} /> {undone ? 'Undone' : 'Undo'}
        </button>
      )}
    </span>
  );
}

// --- design direction & design check ----------------------------------------
const STYLE_NAME = { 'minimal-light': 'Minimal light', 'bold-dark': 'Bold dark', editorial: 'Editorial', corporate: 'Corporate', playful: 'Playful', 'tech-mono': 'Tech mono' };
const RADIUS_NAME = { sharp: 'Sharp corners', soft: 'Soft corners', round: 'Rounded' };
const MOTION_NAME = { none: 'No motion', subtle: 'Subtle motion', lively: 'Lively motion' };

function Chip({ children }) {
  return <span className="px-1.5 py-0.5 rounded-md text-[11px] bg-[var(--s-hover)] text-[var(--s-text)] whitespace-nowrap">{children}</span>;
}

function DirectionCard({ direction }) {
  const { brief = {}, style, fonts = {}, radius, motion, rationale, brandKept, accentDeepened } = direction;
  const facts = [
    brief.audience && ['For', brief.audience],
    brief.goal && ['Goal', brief.goal],
    brief.tone && ['Tone', brief.tone],
  ].filter(Boolean);
  return (
    <span className="block mt-2.5 pt-2 border-t border-[var(--s-border)]">
      <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--s-text)]">
        <Palette size={12} className="text-[var(--s-accent)]" /> Design direction
      </span>
      {facts.length > 0 && (
        <span className="block mt-1 space-y-0.5 text-[11.5px] text-[var(--s-muted)]">
          {facts.map(([k, v]) => (
            <span key={k} className="block">
              <span className="text-[var(--s-faint)]">{k}:</span> {v}
            </span>
          ))}
        </span>
      )}
      <span className="flex flex-wrap gap-1 mt-1.5">
        {style && <Chip>{STYLE_NAME[style] || style}</Chip>}
        {fonts.heading && <Chip>{fonts.heading === fonts.body ? fonts.heading : `${fonts.heading} + ${fonts.body}`}</Chip>}
        {radius && <Chip>{RADIUS_NAME[radius] || radius}</Chip>}
        {motion && <Chip>{MOTION_NAME[motion] || motion}</Chip>}
        {brandKept && <Chip>Your brand kept</Chip>}
        {accentDeepened && (
          <span title={`${accentDeepened.from} → ${accentDeepened.to}: white text on the original failed WCAG contrast`}>
            <Chip>
              <span className="inline-block w-2 h-2 mr-1 rounded-full align-middle" style={{ background: accentDeepened.to }} />
              Accent deepened for contrast
            </Chip>
          </span>
        )}
      </span>
      {rationale && <span className="block mt-1.5 text-[11.5px] italic text-[var(--s-muted)]">{rationale}</span>}
    </span>
  );
}

function QAReport({ qa }) {
  const clean = !qa.remaining?.length;
  return (
    <span className="block mt-2.5 pt-2 border-t border-[var(--s-border)]">
      <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--s-text)]">
        <ShieldCheck size={12} className={clean ? 'text-[#22c55e]' : 'text-[#f59e0b]'} />
        {clean ? 'Design check passed' : 'Design check'}
        {qa.fixed > 0 && <span className="font-normal text-[var(--s-muted)]">· fixed {qa.fixed}</span>}
      </span>
      {!clean && (
        <ul className="mt-1 ml-[18px] space-y-0.5 list-disc text-[11.5px] text-[var(--s-muted)]">
          {qa.remaining.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      )}
      <span className="block mt-1 text-[10.5px] text-[var(--s-faint)]">
        Checked contrast, text fit, frame bounds, overlaps and button sizes from the design data — not a visual review of the rendered page.
      </span>
    </span>
  );
}

export function ArixChat({ style, onClose, tipsOn, onToggleTips }) {
  // Pulled out by name: the actions object also carries scrollRef, and the
  // React Compiler lint treats every property read on an object holding a
  // ref as a ref read during render.
  const { messages, input, setInput, handleSendMessage, isTyping, scrollRef, selection, undo } = useEditorActions();
  const inputRef = useRef(null);
  const endRef = useRef(null);
  const undoRef = useRef(undo);
  const [undone, setUndone] = useState(() => new Set());

  useEffect(() => {
    undoRef.current = undo;
  });

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Keep the newest message in view.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, isTyping]);

  // Reverse exactly the steps one reply made, one frame apart so each undo
  // sees the state left by the previous one.
  const undoReply = async (index, steps) => {
    setUndone((prev) => new Set(prev).add(index));
    for (let i = 0; i < steps; i += 1) {
      undoRef.current?.();
      await nextFrame();
    }
  };

  const suggestions = suggestionsFor(selection || []);
  const use = (s) => {
    setInput(s);
    inputRef.current?.focus();
  };

  return (
    <section
      role="dialog"
      aria-label="Chat with Arix"
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className={cx('absolute z-[56] flex flex-col w-[360px] max-w-[calc(100%-24px)] h-[480px] max-h-[calc(100%-24px)] rounded-2xl overflow-hidden', studio.pill, styles.pop)}
      style={{ background: 'var(--s-panel)', ...style }}
    >
      <header className="flex items-center gap-2.5 h-14 px-3 border-b border-[var(--s-border)] shrink-0">
        <span className="flex items-center justify-center w-9 h-9 rounded-full bg-[var(--s-active)] shrink-0">
          <ArixFox size={30} still />
        </span>
        <div className="flex-1 min-w-0">
          <div className="text-[14px] font-semibold leading-tight">Arix</div>
          <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--s-muted)]">
            <span className={cx('w-1.5 h-1.5 rounded-full', isTyping ? 'bg-[var(--s-accent)] animate-pulse' : 'bg-[#22c55e]')} />
            {isTyping ? (isTyping === 'page' ? 'Building your page…' : 'Working…') : 'Frontend agent · ready'}
          </div>
        </div>
        {onToggleTips && (
          <button
            type="button"
            onClick={onToggleTips}
            title={tipsOn ? 'Turn off canvas tips' : 'Turn on canvas tips'}
            aria-pressed={tipsOn}
            className="flex items-center justify-center w-8 h-8 rounded-lg text-[var(--s-muted)] hover:text-[var(--s-text)] hover:bg-[var(--s-hover)]"
          >
            {tipsOn ? <Lightbulb size={16} /> : <LightbulbOff size={16} />}
          </button>
        )}
        <button type="button" onClick={onClose} title="Close chat (Esc)" className="flex items-center justify-center w-8 h-8 rounded-lg text-[var(--s-muted)] hover:text-[var(--s-text)] hover:bg-[var(--s-hover)]">
          <X size={16} />
        </button>
      </header>

      <div ref={scrollRef} className={cx('flex-1 min-h-0 p-3 space-y-3 overflow-y-auto', studio.scroll)}>
        {messages.length === 0 && (
          <div className="px-2 pt-3 pb-1">
            <p className="text-[14px] font-semibold">Hi, I’m Arix — your frontend agent.</p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--s-muted)]">
              I design like a senior product designer: I research, set a design direction (type, colour, spacing, motion), build, then design-check the result for contrast, text fit and layout problems and fix what I safely can. I can also use every tool in the editor. Select something and ask, or describe what you want.
            </p>
          </div>
        )}

        {messages.map((m, i) => (
          <div key={i} className={cx('flex items-end gap-2', m.role === 'user' ? 'justify-end' : 'justify-start')}>
            {m.role !== 'user' && <ArixFox size={22} still />}
            <div
              className={cx(
                'max-w-[82%] px-3 py-2 rounded-2xl text-[13px] leading-relaxed whitespace-pre-wrap',
                m.role === 'user' ? 'bg-[var(--s-accent)] text-white rounded-br-md' : 'bg-[var(--s-raised)] text-[var(--s-text)] rounded-bl-md',
              )}
            >
              {m.content}
              {m.direction && <DirectionCard direction={m.direction} />}
              {m.qa && <QAReport qa={m.qa} />}
              {Array.isArray(m.done) && m.done.length > 0 && (
                <WorkLog done={m.done} undoSteps={m.undoSteps || 0} undone={undone.has(i)} onUndo={() => undoReply(i, m.undoSteps || 0)} />
              )}
              {m.action === 'login' && (
                <span className="flex gap-1.5 mt-2">
                  <Link href="/login?next=/editor" className="px-2.5 py-1 rounded-lg text-[12px] font-semibold bg-[var(--s-accent)] text-white hover:brightness-105">
                    Sign in
                  </Link>
                  <Link href="/signup" className="px-2.5 py-1 rounded-lg text-[12px] font-semibold border border-[var(--s-border)] hover:bg-[var(--s-hover)]">
                    Create account
                  </Link>
                </span>
              )}
            </div>
          </div>
        ))}

        {isTyping && (
          <div className="flex items-end gap-2">
            <ArixFox size={22} still />
            <div className="min-w-[180px] px-3 py-2.5 rounded-2xl rounded-bl-md bg-[var(--s-raised)]">{isTyping === 'page' ? <PageProgress /> : <Thinking />}</div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Suggestions follow the selection. */}
      {!isTyping && (
        <div className={cx('flex gap-1.5 px-3 pb-2 overflow-x-auto', studio.hscroll)}>
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => use(s)}
              className="px-2.5 py-1 text-[11.5px] whitespace-nowrap rounded-full border border-[var(--s-border)] text-[var(--s-muted)] hover:text-[var(--s-text)] hover:bg-[var(--s-hover)] shrink-0"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      <div className="p-2.5 border-t border-[var(--s-border)] shrink-0">
        {selection?.length > 0 && (
          <div className="mb-1.5 px-1 text-[11px] text-[var(--s-faint)]">
            Working on: {selection.length === 1 ? `the selected ${selection[0].type}` : `${selection.length} selected items`}
          </div>
        )}
        <div className="relative">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation(); // keep canvas shortcuts (V, R, Delete…) out of the chat
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (!isTyping) handleSendMessage();
              }
            }}
            placeholder={selection?.length ? 'What should I do with the selection?' : 'Ask Arix to build or change something…'}
            rows={2}
            className="w-full py-2 pl-3 pr-11 text-[13px] rounded-xl resize-none border border-[var(--s-border)] bg-[var(--s-raised)] text-[var(--s-text)] placeholder:text-[var(--s-faint)] outline-none focus:border-[var(--s-accent)]"
          />
          <button
            type="button"
            title="Send (Enter)"
            onClick={handleSendMessage}
            disabled={!input.trim() || !!isTyping}
            className="absolute right-2 bottom-2.5 p-1.5 rounded-lg bg-[var(--s-accent)] text-white disabled:opacity-40"
          >
            <Send size={15} />
          </button>
        </div>
      </div>
    </section>
  );
}
