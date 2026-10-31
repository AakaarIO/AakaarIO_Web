'use client';

// What Arix should say right now — the one most useful thing, or nothing.
//
// Priority, highest first:
//   1. status    the AI is working / just finished (with the result)
//   2. insight   something specific Arix noticed about YOUR design — the
//                selected text fails contrast, a button is too small, items
//                are almost-but-not-quite aligned, a frame is empty, the page
//                has design-check issues — each with a one-click fix
//   3. how-to    a tip for the tool / selection / panel in use — shown once
//                per session each, so he never repeats himself
//   4. idle      a general tip, only after you've paused for a while, each
//                at most once, then he goes quiet
//
// Insights come from the design check (_lib/designQA.js), run on a debounce
// after edits rather than on every render. A tip is
//   { id, kind, text, action?: { label, run }, ttl }
// where text may mark keys as [Ctrl] [D] (rendered as keycaps). `id` changes
// only when the situation does, so the bubble pops on change, not per render.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useEditorActions } from '../actions';
import { useEditorStore } from '../../../_store/editorStore';
import { checkDesign } from '../../../_lib/designQA';

const IDLE_AFTER = 25000; // ms without input before a general tip
const QA_DELAY = 1200; // ms after the last edit before re-checking the design
const seen = new Set(); // how-to and idle tips already shown this session

const TOOL_TIPS = {
  hand: 'Drag to pan around. Holding [Space] does the same from any tool.',
  frame: 'Drag to draw a frame — a screen or section to design inside.',
  rect: 'Drag to draw a rectangle, or click for a default size. [Shift] keeps it square.',
  ellipse: 'Drag to draw an ellipse. Hold [Shift] for a perfect circle.',
  text: 'Click anywhere to drop a text box, then start typing.',
  connector: 'Drag from one shape to another to connect them.',
};

const SELECTION_TIPS = {
  text: 'Double-click to edit. Font, size and colour are in the bar above.',
  image: 'Drag a corner to resize. Effects adds shadows, blur and more.',
  button: 'Double-click to change the label. Add a link so it opens another frame when you Present.',
  input: 'Inputs become real form fields when you continue to code.',
  logo: 'Double-click to rename your logo, or set brand fonts once in Brand.',
  frame: 'A frame is a screen. Resize in the top bar switches desktop, tablet and mobile.',
  container: '[Ctrl] [D] duplicates it, [Delete] removes it, arrow keys nudge it.',
  connector: 'Change the line style and arrow ends in the bar above.',
};

const PANEL_TIPS = {
  design: 'Start from a screen in your plan, or a blank frame.',
  elements: 'Click to add, or drag exactly where you want it. Icons and photos from the web are in here too.',
  text: 'Pick a heading or a font pairing to add styled text.',
  brand: 'Set brand colours and fonts once — new templates pick them up.',
  uploads: 'Drop images here to use them anywhere.',
  tools: 'Pick a tool and draw. It goes back to Move after one use.',
  pages: 'Each page is its own canvas — one per part of your product.',
  layers: 'Everything on the page, top to bottom. Drag to reorder.',
};

const IDLE_TIPS = [
  { id: 'idle-shortcuts', text: 'Press [?] for every keyboard shortcut.', action: 'shortcuts' },
  { id: 'idle-ask', text: 'Want a change? Click me and describe it — I can edit, align, restyle or build whole pages.', action: 'chat' },
  { id: 'idle-review', text: 'I can review this page for contrast, text fit and layout problems, and fix what I safely can.', action: 'review' },
  { id: 'idle-pan', text: 'Hold [Space] and drag to pan; [Ctrl] + scroll zooms.' },
  { id: 'idle-present', text: 'Present (top right) plays your frames as a clickable prototype.' },
  { id: 'idle-code', text: 'Continue to Code turns this design into a real React app.' },
];

const short = (s, n = 22) => {
  const t = String(s || '').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

// Several items whose left / centre / top edges are within a few pixels of
// each other but not equal — almost certainly meant to line up.
function nearlyAligned(sel) {
  if (sel.length < 2 || sel.length > 12) return null;
  const tests = [
    ['left', (e) => e.x, 'left edges'],
    ['center-h', (e) => e.x + e.width / 2, 'centres'],
    ['top', (e) => e.y, 'top edges'],
  ];
  for (const [to, f, what] of tests) {
    const v = sel.map(f);
    const spread = Math.max(...v) - Math.min(...v);
    if (spread > 0.5 && spread <= 8) return { to, what, spread: Math.round(spread) };
  }
  return null;
}

const KIND_NAME = { contrast: 'contrast', overflow: 'text fit', bounds: 'out of frame', overlap: 'overlapping text', target: 'small buttons' };

const ISSUE_TEXT = {
  contrast: (i) => `${i.message.replace(/ on “.*$/, '')} — hard to read. Want me to fix the colour?`,
  overflow: () => 'This text may not fit its box. I can resize it so nothing gets cut off.',
  target: (i) => `${i.message.replace(/^Button “.*?” is/, 'This button is')} — easy to miss on touch screens.`,
  bounds: () => 'This sticks out of its frame, so it will be clipped when exported.',
};

export function useArixGuide({ enabled }) {
  const a = useEditorActions();
  const ui = useEditorStore((s) => s.ui);
  const elements = a.elements;
  const selection = a.selection;

  // --- design check, debounced after edits ---------------------------------
  const [issues, setIssues] = useState([]);
  useEffect(() => {
    if (!enabled) return undefined;
    const t = setTimeout(() => setIssues(elements.length ? checkDesign(elements) : []), QA_DELAY);
    return () => clearTimeout(t);
  }, [elements, enabled]);

  // --- user idle tracking ----------------------------------------------------
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!enabled) return undefined;
    let timer = 0;
    const reset = () => {
      clearTimeout(timer);
      setIdle(false);
      timer = setTimeout(() => setIdle(true), IDLE_AFTER);
    };
    reset();
    const opts = { passive: true, capture: true };
    window.addEventListener('pointerdown', reset, opts);
    window.addEventListener('keydown', reset, opts);
    window.addEventListener('wheel', reset, opts);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', reset, opts);
      window.removeEventListener('keydown', reset, opts);
      window.removeEventListener('wheel', reset, opts);
    };
  }, [enabled]);

  // --- "done" after the AI finishes, summarising the result -------------------
  const wasTyping = useRef(false);
  const [done, setDone] = useState(null);
  const lastAi = [...(a.messages || [])].reverse().find((m) => m.role === 'ai');
  const lastAiRef = useRef(lastAi);
  useEffect(() => {
    lastAiRef.current = lastAi;
  });
  useEffect(() => {
    const finished = wasTyping.current && !a.isTyping;
    wasTyping.current = !!a.isTyping;
    if (!finished) return undefined;
    const m = lastAiRef.current;
    let text = 'Done! Not quite right? Tell me what to tweak.';
    if (m?.qa) text = m.qa.remaining?.length ? `Page built. I fixed ${m.qa.fixed} design issue${m.qa.fixed === 1 ? '' : 's'}; ${m.qa.remaining.length} need${m.qa.remaining.length === 1 ? 's' : ''} your call — details in the chat.` : `Page built and design-checked${m.qa.fixed ? ` — I fixed ${m.qa.fixed} issue${m.qa.fixed === 1 ? '' : 's'} along the way` : ''}.`;
    else if (m?.done?.some((d) => !d.ok)) text = 'Mostly done — one step didn’t work. Details are in the chat.';
    else if (!m?.done?.length) text = null; // a plain answer: nothing landed on the canvas
    const show = setTimeout(() => setDone(text ? { id: `done-${Date.now()}`, kind: 'done', text, action: m?.undoSteps ? 'undo' : 'chat', undoSteps: m?.undoSteps, ttl: 9000 } : null), 0);
    const hide = setTimeout(() => setDone(null), 9000);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [a.isTyping]);

  // --- pick the tip ----------------------------------------------------------
  const tip = useMemo(() => {
    if (!enabled) return null;
    if (a.isTyping) return { id: 'working', kind: 'status', text: a.isTyping === 'page' ? 'Researching, planning and building your page — about 20 seconds.' : 'On it — I’ll update the canvas in a moment.', ttl: 60000 };
    if (done) return done;
    if (ui.editingId) return null; // typing in a text box: stay out of the way

    // Insights about the selection.
    if (selection.length === 1) {
      const el = selection[0];
      const mine = issues.find((i) => i.id === el.id && ISSUE_TEXT[i.kind]);
      if (mine) return { id: `issue-${el.id}-${mine.kind}`, kind: 'insight', text: ISSUE_TEXT[mine.kind](mine), action: mine.fix ? 'fix-one' : null, issue: mine, ttl: 12000 };
      if (el.type === 'container' && !el.parentId && !elements.some((c) => c.parentId === el.id)) {
        return { id: `empty-${el.id}`, kind: 'insight', text: 'This frame is empty. Drop in a ready-made section, or ask me to design it.', action: 'templates', ttl: 10000 };
      }
    }
    if (selection.length > 1) {
      const near = nearlyAligned(selection);
      if (near) return { id: `near-${selection.map((e) => e.id).join()}`, kind: 'insight', text: `These ${near.what} are ${near.spread}px apart — almost lined up. Snap them exactly?`, action: 'align', align: near.to, ttl: 12000 };
    }

    // How-to, once each per session.
    const howTo = (() => {
      if (a.activeTool && a.activeTool !== 'move' && TOOL_TIPS[a.activeTool]) return { id: `tool-${a.activeTool}`, text: TOOL_TIPS[a.activeTool] };
      if (selection.length > 1) return { id: 'multi', text: `${selection.length} selected — [Ctrl] [G] groups them; the toolbar lines them up.` };
      if (selection.length === 1) {
        const el = selection[0];
        const k = el.type === 'container' && !el.parentId ? 'frame' : el.type;
        return { id: `sel-${k}`, text: SELECTION_TIPS[k] || SELECTION_TIPS.container };
      }
      if (ui.flyoutOpen && !ui.flyoutView && PANEL_TIPS[ui.railTab]) return { id: `panel-${ui.railTab}`, text: PANEL_TIPS[ui.railTab] };
      return null;
    })();
    if (howTo && !seen.has(howTo.id)) return { ...howTo, kind: 'tip', ttl: 7000 };

    if (elements.length === 0) return { id: 'empty-canvas', kind: 'tip', text: 'A blank canvas! Ask me to build a page, pick a template, or press [F] and drag to draw a frame.', action: 'chat', ttl: 12000 };

    // Paused for a while: page-level insight first, then a general tip.
    if (idle && !selection.length) {
      const real = issues.filter((i) => i.severity !== 'info');
      const fixable = real.filter((i) => i.fix);
      if (real.length) {
        const kinds = [...new Set(real.map((i) => KIND_NAME[i.kind] || i.kind))].join(', ');
        return {
          id: `page-issues-${real.map((i) => i.id + i.kind).join()}`,
          kind: 'insight',
          text: `I spotted ${real.length} design issue${real.length === 1 ? '' : 's'} on this page (${kinds}).${fixable.length ? ` I can fix ${fixable.length === real.length ? 'all of them' : fixable.length} safely.` : ''}`,
          action: fixable.length ? 'fix-page' : 'show-issues',
          ttl: 14000,
        };
      }
      const next = IDLE_TIPS.find((t) => !seen.has(t.id));
      if (next) return { ...next, kind: 'tip', ttl: 9000 };
    }
    return null;
  }, [enabled, a.isTyping, done, ui.editingId, ui.flyoutOpen, ui.flyoutView, ui.railTab, selection, issues, elements, a.activeTool, idle]);

  // Mark how-to / idle tips as seen once they've actually been shown.
  useEffect(() => {
    if (tip && (tip.kind === 'tip' || tip.id.startsWith('idle-'))) seen.add(tip.id);
  }, [tip]);

  return tip;
}
