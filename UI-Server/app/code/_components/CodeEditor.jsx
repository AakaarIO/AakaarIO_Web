'use client';

/**
 * CodeEditor
 * ----------------------------------------
 * A real source editor with no dependencies: a transparent textarea sits
 * exactly on top of the highlighted text, so typing, selection, IME and the
 * browser's own undo stack all work, while the colours, gutter and overlays
 * stay live. Every programmatic edit goes through execCommand('insertText'),
 * which keeps Ctrl+Z working.
 *
 *   typing        auto-indent, auto-close brackets and quotes, smart
 *                 backspace, Tab / Shift+Tab, Ctrl+/ comments, Alt+↑↓ move
 *                 lines, Shift+Alt+↑↓ copy lines, Ctrl+Shift+K delete line
 *   autocomplete  snippets (rfc, useState, route …), keywords and words from
 *                 the whole project as you type; ↑ ↓ choose, Tab / Enter accept,
 *                 Esc closes, Ctrl+Space opens it by hand
 *   find          Ctrl+F · replace Ctrl+H · Enter / Shift+Enter · Alt+C/W/R
 *   go to line    Ctrl+G
 *   gutter        line numbers, git changes against the last commit
 *                 (added / modified / deleted), problem markers
 *   in the text   find matches, error / warning squiggles with a hover
 *                 message, matching bracket, indent guides, current line
 *   minimap       with a draggable viewport and diagnostics ticks
 *
 * The page drives it with `command` ({ name, arg, n, at }): goto · find ·
 * gotoPrompt · format · focus; `reveal` ({ line, col, n }) jumps to a spot.
 * While an agent writes a file the view is read-only and the text types in.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, CaseSensitive, ChevronDown, ChevronRight, CircleAlert, Info, Regex, TriangleAlert, WholeWord, X } from 'lucide-react';
import { decorate, highlightLine } from './highlight';
import { COMPLETION_LANGS, completionsFor } from '../_lib/complete';
import { findInText, formatText, keyEdit, lineColOf, lineDiff, offsetOfLine, replaceInText } from '../_lib/editor';
import { zoomOf } from '../_lib/dom';
import Minimap from './Minimap';
import { ContextMenu } from './menus';
import styles from '../ide.module.css';

const SEV_ICON = { error: CircleAlert, warning: TriangleAlert, info: Info };
const SQUIG = { error: 'squigErr', warning: 'squigWarn', info: 'squigInfo' };
const SEV_COLOR = { error: '#ff6369', warning: '#f5b84a', info: '#6aa9ff' };
const RANK = { error: 3, warning: 2, info: 1 };

// Replace text[from, to) keeping the undo stack; falls back to a plain
// value change (still firing React's onChange) where execCommand is missing.
function insertText(ta, from, to, text) {
  ta.focus({ preventScroll: true });
  ta.setSelectionRange(from, to);
  let ok = false;
  try {
    ok = document.execCommand('insertText', false, text);
  } catch {
    ok = false;
  }
  if (!ok) {
    const next = ta.value.slice(0, from) + text + ta.value.slice(to);
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, next);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.setSelectionRange(from + text.length, from + text.length);
  }
}

// The bracket matching the one next to the caret: [offset, offset] or null.
function bracketPair(text, pos) {
  if (text.length > 200000) return null;
  const OPEN = { '(': ')', '[': ']', '{': '}' };
  const CLOSE = { ')': '(', ']': '[', '}': '{' };
  for (const i of [pos - 1, pos]) {
    const c = text[i];
    if (OPEN[c]) {
      let depth = 0;
      for (let j = i; j < Math.min(text.length, i + 20000); j++) {
        if (text[j] === c) depth++;
        else if (text[j] === OPEN[c] && --depth === 0) return [i, j];
      }
    } else if (CLOSE[c]) {
      let depth = 0;
      for (let j = i; j >= Math.max(0, i - 20000); j--) {
        if (text[j] === c) depth++;
        else if (text[j] === CLOSE[c] && --depth === 0) return [j, i];
      }
    }
  }
  return null;
}

export default function CodeEditor({ path, content, base, lang, prefs, writing = null, diagnostics = [], onChange, onSave, onCursor, onFocusPane, reveal, command, onNotify, onCommand, active = true, views, words }) {
  const fs = prefs.fontSize;
  const lh = Math.round(fs * 1.62);
  const tab = prefs.tabSize;

  const taRef = useRef(null);
  const scrollRef = useRef(null);
  const measureRef = useRef(null);
  const findRef = useRef(null);
  const replRef = useRef(null);
  const gotoRef = useRef(null);
  const view = useRef({ top: 0, offset: 0 });

  const [cw, setCw] = useState(fs * 0.6);
  const [cur, setCur] = useState({ line: 1, col: 1, len: 0, offset: 0 });
  const [scroll, setScroll] = useState({ top: 0, h: 0, ch: 0 });
  const [find, setFind] = useState({ open: false, replace: false, query: '', repl: '', caseSensitive: false, regex: false, wholeWord: false, idx: 0 });
  const [goto, setGoto] = useState(null);
  const [hover, setHover] = useState(null);
  const [menu, setMenu] = useState(null);
  const [suggest, setSuggest] = useState(null); // the autocomplete popup

  const shown = writing != null ? content.slice(0, writing) : content;
  const lines = useMemo(() => shown.split('\n'), [shown]);
  const tokens = useMemo(() => lines.map((l) => highlightLine(l, lang)), [lines, lang]);
  const widest = useMemo(() => lines.reduce((n, l) => Math.max(n, l.length), 0), [lines]);
  const diags = writing != null ? [] : diagnostics;

  // ─── Find ─────────────────────────────────────────────────────────
  const matches = useMemo(() => (find.open && find.query ? findInText(shown, find.query, find) : []), [find.open, find.query, find.caseSensitive, find.regex, find.wholeWord, shown]);
  const matchIdx = matches.length ? ((find.idx % matches.length) + matches.length) % matches.length : -1;

  // ─── Decorations ──────────────────────────────────────────────────
  const pair = useMemo(() => (cur.len === 0 && writing == null ? bracketPair(shown, cur.offset) : null), [shown, cur.offset, cur.len, writing]);
  const decoMap = useMemo(() => {
    const m = new Map();
    const add = (line, d) => {
      const a = m.get(line);
      if (a) a.push(d);
      else m.set(line, [d]);
    };
    matches.forEach((mt, i) => add(mt.line, { s: mt.start, e: mt.end, cls: i === matchIdx ? 'findCur' : 'find' }));
    for (const d of diags) add(d.line, { s: d.col - 1, e: Math.max(d.endCol - 1, d.col), cls: SQUIG[d.severity] });
    if (pair) {
      for (const off of pair) {
        const lc = lineColOf(shown, off);
        add(lc.line, { s: lc.col - 1, e: lc.col, cls: 'bracket' });
      }
    }
    return m;
  }, [matches, matchIdx, diags, pair, shown]);

  const sevByLine = useMemo(() => {
    const m = new Map();
    for (const d of diags) if ((RANK[d.severity] || 0) > (RANK[m.get(d.line)] || 0)) m.set(d.line, d.severity);
    return m;
  }, [diags]);

  const diff = useMemo(() => (base != null && writing == null ? lineDiff(base, shown) : null), [base, shown, writing]);

  const marks = useMemo(() => {
    const out = [];
    for (const [line, sev] of sevByLine) out.push({ line, color: SEV_COLOR[sev] });
    matches.forEach((mt) => out.push({ line: mt.line, color: 'rgba(255,200,60,0.9)' }));
    if (diff) {
      diff.added.forEach((line) => out.push({ line, color: '#3ddc97', side: 'left' }));
      diff.modified.forEach((line) => out.push({ line, color: '#6aa9ff', side: 'left' }));
    }
    return out.slice(0, 600);
  }, [sevByLine, matches, diff]);

  // ─── Measuring and scrolling ──────────────────────────────────────
  useLayoutEffect(() => {
    const w = measureRef.current?.getBoundingClientRect().width;
    if (w) setCw(w / 20);
  }, [fs]);

  const syncScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    view.current.top = el.scrollTop;
    setScroll({ top: el.scrollTop, h: el.clientHeight, ch: el.scrollHeight });
  }, []);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(syncScroll);
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncScroll]);
  useEffect(syncScroll, [lines.length, lh, syncScroll]);

  // keep what the agent is typing in view
  useEffect(() => {
    if (writing != null && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [writing]);

  const ensureVisible = useCallback(
    (line) => {
      const el = scrollRef.current;
      if (!el) return;
      const top = (line - 1) * lh;
      if (top < el.scrollTop + lh * 2 || top > el.scrollTop + el.clientHeight - lh * 3) el.scrollTop = Math.max(0, top - el.clientHeight / 3);
    },
    [lh],
  );

  // ─── Cursor ───────────────────────────────────────────────────────
  const onCursorRef = useRef(onCursor);
  useEffect(() => {
    onCursorRef.current = onCursor;
  });
  const updateCursor = useCallback(() => {
    const ta = taRef.current;
    if (!ta) return;
    const s = ta.selectionStart;
    const lc = lineColOf(ta.value, s);
    const next = { line: lc.line, col: lc.col, len: Math.abs(ta.selectionEnd - s), offset: s };
    view.current.offset = s;
    setCur((c) => (c.line === next.line && c.col === next.col && c.len === next.len && c.offset === next.offset ? c : next));
    onCursorRef.current?.(next);
  }, []);
  useEffect(() => {
    const on = () => document.activeElement === taRef.current && requestAnimationFrame(updateCursor);
    document.addEventListener('selectionchange', on);
    return () => document.removeEventListener('selectionchange', on);
  }, [updateCursor]);

  const gotoLine = useCallback(
    (line, col = 1) => {
      const ta = taRef.current;
      if (!ta) return;
      const n = Math.max(1, Math.min(line, ta.value.split('\n').length));
      const off = Math.min(ta.value.length, offsetOfLine(ta.value, n) + Math.max(0, col - 1));
      ta.focus({ preventScroll: true });
      ta.setSelectionRange(off, off);
      ensureVisible(n);
      updateCursor();
    },
    [ensureVisible, updateCursor],
  );

  // each file keeps its scroll position and caret while you're elsewhere
  useLayoutEffect(() => {
    const saved = views?.get(path);
    const el = scrollRef.current;
    if (el) el.scrollTop = saved?.top || 0;
    const ta = taRef.current;
    if (ta && saved?.offset != null) ta.setSelectionRange(Math.min(saved.offset, ta.value.length), Math.min(saved.offset, ta.value.length));
    view.current = { top: saved?.top || 0, offset: saved?.offset || 0 };
    updateCursor();
    syncScroll();
    return () => views?.set(path, { ...view.current });
  }, [path]);

  // jump requests from outside (search results, problems, outline, palette)
  useEffect(() => {
    if (reveal?.n) gotoLine(reveal.line, reveal.col || 1);
  }, [reveal?.n]);

  // ─── Edits ────────────────────────────────────────────────────────
  const replaceAll = useCallback((next) => {
    const ta = taRef.current;
    if (!ta || ta.value === next) return false;
    const keep = Math.min(ta.selectionStart, next.length);
    insertText(ta, 0, ta.value.length, next);
    ta.setSelectionRange(keep, keep);
    return true;
  }, []);

  const openFind = useCallback(
    (replace = false) => {
      const ta = taRef.current;
      let seed = '';
      if (ta && ta.selectionEnd > ta.selectionStart) {
        const t = ta.value.slice(ta.selectionStart, ta.selectionEnd);
        if (!t.includes('\n') && t.length < 120) seed = t;
      }
      setGoto(null);
      setFind((f) => ({ ...f, open: true, replace: replace || f.replace, query: seed || f.query }));
      requestAnimationFrame(() => {
        (replace ? replRef.current || findRef.current : findRef.current)?.focus();
        findRef.current?.select();
      });
    },
    [],
  );
  const openGoto = useCallback(() => {
    setFind((f) => ({ ...f, open: false }));
    setGoto(String(cur.line));
    requestAnimationFrame(() => gotoRef.current?.select());
  }, [cur.line]);

  // ─── Autocomplete ─────────────────────────────────────────────────
  const computeSuggest = (force = false) => {
    const ta = taRef.current;
    if (!ta || ta.selectionStart !== ta.selectionEnd || !COMPLETION_LANGS.has(lang)) return setSuggest(null);
    const pos = ta.selectionStart;
    const m = /[@A-Za-z_$][\w$]*$/.exec(ta.value.slice(Math.max(0, pos - 60), pos));
    if (!m || (m[0].length < 2 && !force) || (!force && /[\w$]/.test(ta.value[pos] || ''))) return setSuggest(null);
    const items = completionsFor(m[0], lang, words || new Set());
    if (!items.length) return setSuggest(null);
    const lc = lineColOf(ta.value, pos - m[0].length);
    setSuggest({ items, index: 0, from: pos - m[0].length, end: pos, line: lc.line, col: lc.col });
  };
  const acceptSuggestion = (item) => {
    const ta = taRef.current;
    const s = suggest;
    if (!ta || !s) return;
    const ls = ta.value.lastIndexOf('\n', s.from - 1) + 1;
    const indent = /^[ \t]*/.exec(ta.value.slice(ls, s.from))[0];
    let body = (item.kind === 'snippet' ? item.body : item.label).replace(/\n/g, `\n${indent}`);
    const at = body.indexOf('$0');
    body = body.replace('$0', '');
    insertText(ta, s.from, s.end, body);
    const pos = s.from + (at >= 0 ? at : body.length);
    ta.setSelectionRange(pos, pos);
    setSuggest(null);
    updateCursor();
  };

  // commands from the page (a stale one — from before this editor mounted — is ignored)
  useEffect(() => {
    if (!command || Date.now() - command.at > 2000) return;
    const { name, arg } = command;
    if (name === 'goto') gotoLine(arg.line, arg.col || 1);
    else if (name === 'find') openFind(!!arg);
    else if (name === 'gotoPrompt') openGoto();
    else if (name === 'focus') taRef.current?.focus({ preventScroll: true });
    else if (name === 'suggest') computeSuggest(true);
    else if (name === 'format') {
      const ta = taRef.current;
      if (ta) onNotify?.(replaceAll(formatText(ta.value, lang, tab)) ? 'Formatted document' : 'Already formatted', 'ok');
    }
  }, [command?.n]);

  const onKeyDown = (e) => {
    if (e.nativeEvent.isComposing) return;
    if (suggest) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const d = e.key === 'ArrowDown' ? 1 : -1;
        setSuggest((s) => ({ ...s, index: (s.index + d + s.items.length) % s.items.length }));
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        acceptSuggestion(suggest.items[suggest.index]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSuggest(null);
        return;
      }
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) setSuggest(null);
    }
    if ((e.ctrlKey || e.metaKey) && e.key === ' ') {
      e.preventDefault();
      computeSuggest(true);
      return;
    }
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (ctrl && !e.altKey && !e.shiftKey) {
      if (k === 'f') return e.preventDefault(), openFind(false);
      if (k === 'h') return e.preventDefault(), openFind(true);
      if (k === 'g') return e.preventDefault(), openGoto();
      if (k === 's') return e.preventDefault(), onSave?.();
    }
    if (e.key === 'F3') {
      e.preventDefault();
      if (matches.length) stepMatch(e.shiftKey ? -1 : 1);
      return;
    }
    const ta = e.target;
    const r = keyEdit(e.nativeEvent, ta.value, ta.selectionStart, ta.selectionEnd, { tabSize: tab, lang });
    if (!r) return;
    e.preventDefault();
    if (r.move != null) ta.setSelectionRange(r.move, r.move);
    else {
      insertText(ta, r.from, r.to, r.insert);
      ta.setSelectionRange(r.selStart, r.selEnd);
    }
    updateCursor();
  };

  // ─── Find actions ─────────────────────────────────────────────────
  const stepMatch = (delta) => {
    if (!matches.length) return;
    const next = (((matchIdx + delta) % matches.length) + matches.length) % matches.length;
    setFind((f) => ({ ...f, idx: next }));
    ensureVisible(matches[next].line);
  };
  const setQuery = (query) => {
    const ms = findInText(taRef.current?.value || '', query, find);
    const idx = Math.max(0, ms.findIndex((m) => m.line >= cur.line));
    setFind((f) => ({ ...f, query, idx }));
    if (ms[idx]) ensureVisible(ms[idx].line);
  };
  const toggle = (key) => setFind((f) => ({ ...f, [key]: !f[key], idx: 0 }));
  const closeFind = () => {
    const m = matches[matchIdx];
    setFind((f) => ({ ...f, open: false }));
    const ta = taRef.current;
    if (ta) {
      ta.focus({ preventScroll: true });
      if (m) {
        const off = offsetOfLine(ta.value, m.line) + m.start;
        ta.setSelectionRange(off, off + (m.end - m.start));
      }
    }
  };
  const replaceOne = () => {
    const ta = taRef.current;
    const m = matches[matchIdx];
    if (!ta || !m) return;
    const off = offsetOfLine(ta.value, m.line) + m.start;
    const matched = ta.value.slice(off, off + (m.end - m.start));
    const text = find.regex ? matched.replace(new RegExp(find.query, find.caseSensitive ? '' : 'i'), find.repl) : find.repl;
    insertText(ta, off, off + matched.length, text);
    findRef.current?.focus();
  };
  const replaceEvery = () => {
    const ta = taRef.current;
    if (!ta) return;
    const { text, count } = replaceInText(ta.value, find.query, find.repl, find);
    if (!count) return;
    insertText(ta, 0, ta.value.length, text);
    onNotify?.(`Replaced ${count} occurrence${count === 1 ? '' : 's'}`, 'ok');
    findRef.current?.focus();
  };
  const onFindKey = (e) => {
    if (e.key === 'Escape') return e.preventDefault(), closeFind();
    if (e.key === 'Enter') return e.preventDefault(), e.target === replRef.current ? replaceOne() : stepMatch(e.shiftKey ? -1 : 1);
    if (e.altKey && !e.ctrlKey) {
      const k = e.key.toLowerCase();
      const map = { c: 'caseSensitive', w: 'wholeWord', r: 'regex' };
      if (map[k]) return e.preventDefault(), toggle(map[k]);
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h') return e.preventDefault(), setFind((f) => ({ ...f, replace: true }));
  };

  // ─── Hover on a squiggle → its message ────────────────────────────
  const onMouseMove = (e) => {
    if (!diags.length) return hover && setHover(null);
    const r = e.currentTarget.getBoundingClientRect();
    const z = zoomOf(e.currentTarget);
    const x = (e.clientX - r.left) / z;
    const line = Math.floor((e.clientY - r.top) / z / lh) + 1;
    const col = Math.floor(x / cw) + 1;
    const d = diags.find((q) => q.line === line && col >= q.col && col <= Math.max(q.endCol, q.col + 1));
    if (!d) return hover && setHover(null);
    if (hover?.d === d) return;
    setHover({ d, left: Math.min(x, Math.max(40, r.width / z - 340)), top: line * lh + 2 });
  };

  // ─── Context menu ─────────────────────────────────────────────────
  const menuItems = () => {
    const ta = taRef.current;
    const hasSel = ta && ta.selectionEnd > ta.selectionStart;
    return [
      { label: 'Command Palette…', shortcut: 'Ctrl K', onClick: () => onCommand?.('palette') },
      { divider: true },
      { label: 'Go to Line…', shortcut: 'Ctrl G', onClick: openGoto },
      { label: 'Find…', shortcut: 'Ctrl F', onClick: () => openFind(false) },
      { label: 'Replace…', shortcut: 'Ctrl H', onClick: () => openFind(true) },
      { divider: true },
      { label: 'Format Document', onClick: () => onCommand?.('format') },
      { label: 'Toggle Line Comment', shortcut: 'Ctrl /', onClick: () => {
        const t = taRef.current;
        t?.focus();
        const r = keyEdit({ key: '/', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }, t.value, t.selectionStart, t.selectionEnd, { tabSize: tab, lang });
        if (r) {
          insertText(t, r.from, r.to, r.insert);
          t.setSelectionRange(r.selStart, r.selEnd);
        }
      } },
      { divider: true },
      { label: 'Cut', shortcut: 'Ctrl X', disabled: !hasSel, onClick: () => (ta.focus(), document.execCommand('cut')) },
      { label: 'Copy', shortcut: 'Ctrl C', disabled: !hasSel, onClick: () => (ta.focus(), document.execCommand('copy')) },
      { label: 'Paste', shortcut: 'Ctrl V', onClick: () => navigator.clipboard?.readText().then((t) => insertText(ta, ta.selectionStart, ta.selectionEnd, t)).catch(() => onNotify?.('Use Ctrl+V to paste', 'info')) },
      { label: 'Select All', shortcut: 'Ctrl A', onClick: () => (ta.focus(), ta.select()) },
    ];
  };

  // ─── Render ───────────────────────────────────────────────────────
  const digits = Math.max(3, String(lines.length).length);
  const caretLine = writing != null ? lines.length - 1 : -1;

  return (
    <div className={styles.editor} data-theme={prefs.editorTheme} data-active={active ? 'true' : 'false'} style={{ '--ed-fs': `${fs}px`, '--ed-lh': `${lh}px`, '--ed-tab': tab }}>
      <span ref={measureRef} className={styles.edMeasure} aria-hidden="true">
        {'0'.repeat(20)}
      </span>

      {find.open && (
        <div className={styles.findBar} role="search" aria-label="Find in file" onKeyDown={onFindKey}>
          <button type="button" className={styles.findExpand} onClick={() => setFind((f) => ({ ...f, replace: !f.replace }))} aria-label={find.replace ? 'Hide replace' : 'Show replace'} aria-expanded={find.replace}>
            {find.replace ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          <div className={styles.findRows}>
            <div className={styles.findRow}>
              <input ref={findRef} value={find.query} onChange={(e) => setQuery(e.target.value)} placeholder="Find" aria-label="Find" spellCheck={false} />
              <button type="button" className={styles.findToggle} aria-pressed={find.caseSensitive} title="Match case (Alt+C)" onClick={() => toggle('caseSensitive')}>
                <CaseSensitive size={15} />
              </button>
              <button type="button" className={styles.findToggle} aria-pressed={find.wholeWord} title="Whole word (Alt+W)" onClick={() => toggle('wholeWord')}>
                <WholeWord size={15} />
              </button>
              <button type="button" className={styles.findToggle} aria-pressed={find.regex} title="Regular expression (Alt+R)" onClick={() => toggle('regex')}>
                <Regex size={15} />
              </button>
              <span className={styles.findCount} data-empty={find.query && !matches.length ? 'true' : 'false'}>
                {matches.length ? `${matchIdx + 1} of ${matches.length}` : find.query ? 'No results' : ''}
              </span>
              <button type="button" className={styles.findBtn} onClick={() => stepMatch(-1)} disabled={!matches.length} aria-label="Previous match" title="Previous match (Shift+Enter)">
                <ArrowUp size={14} />
              </button>
              <button type="button" className={styles.findBtn} onClick={() => stepMatch(1)} disabled={!matches.length} aria-label="Next match" title="Next match (Enter)">
                <ArrowDown size={14} />
              </button>
              <button type="button" className={styles.findBtn} onClick={closeFind} aria-label="Close find" title="Close (Esc)">
                <X size={14} />
              </button>
            </div>
            {find.replace && (
              <div className={styles.findRow}>
                <input ref={replRef} value={find.repl} onChange={(e) => setFind((f) => ({ ...f, repl: e.target.value }))} placeholder="Replace" aria-label="Replace with" spellCheck={false} />
                <button type="button" className={styles.findText} onClick={replaceOne} disabled={!matches.length}>
                  Replace
                </button>
                <button type="button" className={styles.findText} onClick={replaceEvery} disabled={!matches.length}>
                  Replace all
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {goto != null && (
        <form
          className={styles.gotoBar}
          onSubmit={(e) => {
            e.preventDefault();
            const n = parseInt(goto, 10);
            if (n) gotoLine(n);
            setGoto(null);
          }}
        >
          <label htmlFor="goto-line">Go to line</label>
          <input
            id="goto-line"
            ref={gotoRef}
            value={goto}
            inputMode="numeric"
            onChange={(e) => setGoto(e.target.value.replace(/[^\d]/g, ''))}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setGoto(null);
                taRef.current?.focus();
              }
            }}
            onBlur={() => setGoto(null)}
            aria-label={`Line number, 1 to ${lines.length}`}
          />
          <span>of {lines.length}</span>
        </form>
      )}

      <div className={styles.edBody}>
        <div ref={scrollRef} className={styles.edScroll} onScroll={syncScroll}>
          <div className={styles.edInner} style={{ height: lines.length * lh + 120, '--widest': widest }}>
            <div className={styles.gutter} style={{ width: `calc(${digits}ch + 46px)` }} aria-hidden="true">
              {lines.map((_, i) => {
                const n = i + 1;
                const kind = diff?.added.has(n) ? 'added' : diff?.modified.has(n) ? 'modified' : diff?.deleted.has(n) ? 'deleted' : undefined;
                return (
                  <span
                    key={i}
                    className={`${styles.gutterRow} ${n === cur.line && writing == null ? styles.gutterNow : ''} ${i === caretLine ? styles.gutterNow : ''}`}
                    data-diff={kind}
                    data-sev={sevByLine.get(n)}
                    onMouseDown={(e) => {
                      if (writing != null) return;
                      e.preventDefault();
                      const ta = taRef.current;
                      const a = offsetOfLine(ta.value, n);
                      const b = ta.value.indexOf('\n', a);
                      ta.focus({ preventScroll: true });
                      ta.setSelectionRange(a, b < 0 ? ta.value.length : b + 1);
                    }}
                  >
                    {n}
                  </span>
                );
              })}
            </div>

            <div className={styles.edText} onMouseMove={onMouseMove} onMouseLeave={() => hover && setHover(null)}>
              {prefs.lineHighlight && writing == null && <div className={styles.curLine} style={{ top: (cur.line - 1) * lh }} aria-hidden="true" />}
              <div className={styles.edLines} aria-hidden={writing == null}>
                {tokens.map((tk, i) => {
                  const lead = /^ */.exec(lines[i])[0].length;
                  return (
                    <div key={i} className={styles.ln} style={lead >= tab ? { '--lead': `${Math.floor(lead / tab) * tab}ch` } : undefined}>
                      {decorate(tk, decoMap.get(i + 1)).map((seg, j) => {
                        const cls = [seg.tok ? styles[`t_${seg.tok}`] : '', ...(seg.cls || []).map((c) => styles[c])].filter(Boolean).join(' ');
                        return (
                          <span key={j} className={cls || undefined}>
                            {seg.text}
                          </span>
                        );
                      })}
                      {i === caretLine && <span className={styles.caret} />}
                    </div>
                  );
                })}
              </div>
              {writing == null && (
                <textarea
                  key={path}
                  ref={taRef}
                  className={styles.edInput}
                  value={content}
                  onChange={(e) => {
                    onChange(e.target.value);
                    const kind = e.nativeEvent.inputType || '';
                    if (kind.startsWith('insert') && !kind.includes('Paste')) setTimeout(() => computeSuggest(false), 0);
                    else if (suggest) setSuggest(null);
                  }}
                  onBlur={() => setSuggest(null)}
                  onKeyDown={onKeyDown}
                  onFocus={() => {
                    onFocusPane?.();
                    updateCursor();
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenu({ x: e.clientX, y: e.clientY, items: menuItems() });
                  }}
                  onMouseUp={() => {
                    setSuggest(null);
                    updateCursor();
                  }}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  autoComplete="off"
                  wrap="off"
                  data-gramm="false"
                  aria-label={`Edit ${path}`}
                />
              )}
              {suggest && (
                <ul className={styles.suggest} role="listbox" aria-label="Suggestions" style={{ left: (suggest.col - 1) * cw, top: suggest.line * lh + 2 }}>
                  {suggest.items.map((it, i) => (
                    <li
                      key={`${it.kind}-${it.label}`}
                      role="option"
                      aria-selected={i === suggest.index}
                      data-sel={i === suggest.index ? 'true' : undefined}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        acceptSuggestion(it);
                      }}
                    >
                      <i data-kind={it.kind}>{it.kind === 'snippet' ? '⌘' : it.kind === 'keyword' ? 'k' : 'a'}</i>
                      <span>
                        <b>{it.label.slice(0, suggest.end - suggest.from)}</b>
                        {it.label.slice(suggest.end - suggest.from)}
                      </span>
                      <small>{it.detail}</small>
                    </li>
                  ))}
                </ul>
              )}
              {hover && (
                <div className={styles.hoverTip} style={{ left: hover.left, top: hover.top }} role="tooltip" data-sev={hover.d.severity}>
                  {(() => {
                    const I = SEV_ICON[hover.d.severity];
                    return <I size={13} />;
                  })()}
                  <span>{hover.d.message}</span>
                  <small>{hover.d.source}</small>
                </div>
              )}
            </div>
          </div>
        </div>
        {prefs.minimap && (
          <Minimap
            tokens={tokens}
            scrollTop={scroll.top}
            viewH={scroll.h}
            contentH={scroll.ch}
            marks={marks}
            theme={prefs.editorTheme}
            onScrollTo={(y) => {
              if (scrollRef.current) scrollRef.current.scrollTop = Math.max(0, y);
            }}
          />
        )}
      </div>

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}
