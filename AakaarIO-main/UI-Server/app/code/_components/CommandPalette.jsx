'use client';

/**
 * CommandPalette  (Ctrl/⌘ K · Ctrl P · Ctrl Shift P)
 * ----------------------------------------
 * One box for everything:
 *
 *   (nothing)   recent files and the commands you're likely to want
 *   text        files (fuzzy, by path), commands, symbols in the open file,
 *               and "Ask AI" — which sends the text to the assistant
 *   >           commands only          :42   go to line 42
 *   @           symbols in this file   #     symbols anywhere in the project
 *
 * ↑ ↓ choose · Enter runs · Esc closes. The matched letters are marked.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, CornerDownLeft, Hash, Search, Sparkles } from 'lucide-react';
import { baseName, dirName, fuzzy } from '../_lib/editor';
import { FileIcon } from './icons';
import styles from '../ide.module.css';

function Marked({ text, idx = [] }) {
  if (!idx.length) return text;
  const set = new Set(idx);
  const out = [];
  let run = '';
  let on = false;
  [...text].forEach((ch, i) => {
    const hit = set.has(i);
    if (hit !== on && run) {
      out.push(on ? <mark key={i}>{run}</mark> : run);
      run = '';
    }
    on = hit;
    run += ch;
  });
  if (run) out.push(on ? <mark key="end">{run}</mark> : run);
  return out;
}

// `tight` (commands, symbols): the letters must sit close together, so a long
// title doesn't match just because its letters appear somewhere in order.
const rank = (list, q, textOf, limit, tight = false) =>
  list
    .map((it) => ({ it, m: fuzzy(q, textOf(it)) }))
    .filter((x) => x.m && (!tight || x.m.gaps <= Math.max(2, q.length)))
    .sort((a, b) => b.m.score - a.m.score)
    .slice(0, limit);

export default function CommandPalette({ open, initial = '', onClose, files, recent, commands, symbols, wsSymbols, lines, onCommand, onOpenFile, onOpenAt, onGoto, onAsk }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setQuery(initial);
    setIndex(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open, initial]);

  const rows = useMemo(() => {
    const out = [];
    const section = (title) => out.push({ kind: 'section', title });
    const raw = query;
    const mode = raw[0] === '>' ? 'cmd' : raw[0] === ':' ? 'line' : raw[0] === '@' ? 'sym' : raw[0] === '#' ? 'ws' : 'all';
    const q = (mode === 'all' ? raw : raw.slice(1)).trim();

    if (mode === 'line') {
      const n = parseInt(q, 10);
      out.push(
        n
          ? { kind: 'goto', title: `Go to line ${Math.min(n, lines)}`, sub: `of ${lines}`, run: () => onGoto(n) }
          : { kind: 'hint', title: `Type a line number between 1 and ${lines}` },
      );
      return out;
    }
    if (mode === 'ws') {
      const list = q ? rank(wsSymbols, q, (s) => s.name, 40, true) : wsSymbols.slice(0, 40).map((it) => ({ it, m: { idx: [] } }));
      if (!list.length) out.push({ kind: 'hint', title: q ? 'No matching symbols in the project' : 'Type a function, type or model name to find it anywhere in the project' });
      list.forEach(({ it, m }) => out.push({ kind: 'symbol', title: it.name, sub: it.kind, where: `${baseName(it.path)}:${it.line}`, idx: m.idx, run: () => onOpenAt(it.path, it.line) }));
      return out;
    }
    if (mode === 'sym') {
      const list = q ? rank(symbols, q, (s) => s.name, 30, true) : symbols.slice(0, 30).map((it) => ({ it, m: { idx: [] } }));
      if (!list.length) out.push({ kind: 'hint', title: symbols.length ? 'No matching symbols' : 'This file has no symbols' });
      list.forEach(({ it, m }) => out.push({ kind: 'symbol', title: it.name, sub: it.kind, line: it.line, idx: m.idx, run: () => onGoto(it.line) }));
      return out;
    }
    if (mode === 'cmd') {
      const list = q ? rank(commands, q, (c) => c.title, 40, true) : commands.slice(0, 40).map((it) => ({ it, m: { idx: [] } }));
      if (!list.length) out.push({ kind: 'hint', title: 'No matching commands' });
      list.forEach(({ it, m }) => out.push({ kind: 'command', title: it.title, shortcut: it.shortcut, group: it.group, idx: m.idx, run: () => onCommand(it) }));
      return out;
    }
    if (!q) {
      section('Recent files');
      recent.slice(0, 6).forEach((p) => out.push({ kind: 'file', path: p, idx: [], run: () => onOpenFile(p) }));
      section('Suggested commands');
      commands.filter((c) => c.suggest).slice(0, 7).forEach((c) => out.push({ kind: 'command', title: c.title, shortcut: c.shortcut, group: c.group, idx: [], run: () => onCommand(c) }));
      return out;
    }
    const f = rank(files, q, (p) => p, 8);
    if (f.length) {
      section('Files');
      f.forEach(({ it, m }) => out.push({ kind: 'file', path: it, idx: m.idx, run: () => onOpenFile(it) }));
    }
    const c = rank(commands, q, (x) => x.title, 6, true);
    if (c.length) {
      section('Commands');
      c.forEach(({ it, m }) => out.push({ kind: 'command', title: it.title, shortcut: it.shortcut, group: it.group, idx: m.idx, run: () => onCommand(it) }));
    }
    const s = rank(symbols, q, (x) => x.name, 4, true);
    if (s.length) {
      section('Symbols in this file');
      s.forEach(({ it, m }) => out.push({ kind: 'symbol', title: it.name, sub: it.kind, line: it.line, idx: m.idx, run: () => onGoto(it.line) }));
    }
    section('Assistant');
    out.push({ kind: 'ai', title: `Ask AI: “${q}”`, run: () => onAsk(q) });
    return out;
  }, [query, files, recent, commands, symbols, wsSymbols, lines, onCommand, onOpenFile, onOpenAt, onGoto, onAsk]);

  const selectable = rows.map((r, i) => (r.kind === 'section' || r.kind === 'hint' ? -1 : i)).filter((i) => i >= 0);
  const sel = selectable[Math.min(index, selectable.length - 1)] ?? -1;

  useEffect(() => setIndex(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [sel, rows]);

  if (!open) return null;

  const run = (row) => {
    if (!row?.run) return;
    onClose();
    // let the palette unmount (and focus return) before the action moves focus
    setTimeout(row.run, 0);
  };
  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const d = e.key === 'ArrowDown' ? 1 : -1;
      setIndex((i) => (i + d + selectable.length) % Math.max(1, selectable.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(rows[sel]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'Tab') e.preventDefault();
  };

  return (
    <div className={styles.paletteBack} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={styles.palette} role="dialog" aria-modal="true" aria-label="Command palette">
        <div className={styles.paletteInput}>
          <Search size={16} aria-hidden="true" />
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={sel >= 0 ? `pal-${sel}` : undefined}
            aria-label="Search files, commands and symbols, or ask AI"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search files, run commands, or ask AI…"
            spellCheck={false}
            autoComplete="off"
          />
          <kbd>Esc</kbd>
        </div>

        <ul ref={listRef} id="palette-list" role="listbox" className={styles.paletteList}>
          {rows.map((r, i) => {
            if (r.kind === 'section')
              return (
                <li key={`s${i}`} role="presentation" className={styles.paletteSection}>
                  {r.title}
                </li>
              );
            if (r.kind === 'hint')
              return (
                <li key={`h${i}`} role="presentation" className={styles.paletteHint}>
                  {r.title}
                </li>
              );
            const selected = i === sel;
            return (
              <li
                key={`${r.kind}-${i}`}
                id={`pal-${i}`}
                role="option"
                aria-selected={selected}
                data-selected={selected}
                className={styles.paletteRow}
                onMouseMove={() => selectable.indexOf(i) !== index && setIndex(selectable.indexOf(i))}
                onClick={() => run(r)}
              >
                {r.kind === 'file' && (
                  <>
                    <FileIcon path={r.path} />
                    <span className={styles.palTitle}>
                      <Marked text={baseName(r.path)} idx={r.idx.filter((x) => x > dirName(r.path).length).map((x) => x - dirName(r.path).length - 1)} />
                    </span>
                    <small className={styles.palSub}>
                      <Marked text={dirName(r.path)} idx={r.idx.filter((x) => x <= dirName(r.path).length)} />
                    </small>
                  </>
                )}
                {r.kind === 'command' && (
                  <>
                    <ArrowRight size={14} className={styles.palIcon} />
                    <span className={styles.palTitle}>
                      <Marked text={r.title} idx={r.idx} />
                    </span>
                    {r.group && <small className={styles.palSub}>{r.group}</small>}
                    {r.shortcut && <kbd>{r.shortcut}</kbd>}
                  </>
                )}
                {r.kind === 'symbol' && (
                  <>
                    <Hash size={14} className={styles.palIcon} />
                    <span className={styles.palTitle}>
                      <Marked text={r.title} idx={r.idx} />
                    </span>
                    <small className={styles.palSub}>
                      {r.sub} · {r.where ?? `line ${r.line}`}
                    </small>
                  </>
                )}
                {r.kind === 'goto' && (
                  <>
                    <CornerDownLeft size={14} className={styles.palIcon} />
                    <span className={styles.palTitle}>{r.title}</span>
                    <small className={styles.palSub}>{r.sub}</small>
                  </>
                )}
                {r.kind === 'ai' && (
                  <>
                    <Sparkles size={14} className={styles.palAi} />
                    <span className={styles.palTitle}>{r.title}</span>
                    <small className={styles.palSub}>opens the assistant</small>
                  </>
                )}
              </li>
            );
          })}
        </ul>

        <div className={styles.paletteFoot}>
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> navigate
          </span>
          <span>
            <kbd>↵</kbd> open
          </span>
          <span>
            <kbd>&gt;</kbd> commands
          </span>
          <span>
            <kbd>:</kbd> line
          </span>
          <span>
            <kbd>@</kbd> symbol
          </span>
          <span>
            <kbd>#</kbd> project symbol
          </span>
        </div>
      </div>
    </div>
  );
}
