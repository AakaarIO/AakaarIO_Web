'use client';

/**
 * DiffView
 * ----------------------------------------
 * Compares two versions of a file — the working copy against the last
 * commit, or against a snapshot from the local-history timeline.
 *
 *   inline / side-by-side   switch layouts
 *   ↑ ↓                     previous / next change (also F7 / Shift+F7)
 *   +N −M                   how many lines were added and removed
 *   Revert                  put the old version back (asks first)
 *
 * Unchanged stretches are folded away with three lines of context around
 * each change; click a fold to open it. Code is coloured like the editor.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Columns2, FileText, Rows2, RotateCcw, X } from 'lucide-react';
import { baseName, dirName, diffLines } from '../_lib/editor';
import { decorate, highlightLine } from './highlight';
import { FileIcon } from './icons';
import styles from '../ide.module.css';

const CONTEXT = 3;

function Code({ text, lang }) {
  return decorate(highlightLine(text, lang), null).map((seg, i) => (
    <span key={i} className={seg.tok ? styles[`t_${seg.tok}`] : undefined}>
      {seg.text}
    </span>
  ));
}

export default function DiffView({ path, base, current, baseLabel, currentLabel, lang, prefs, onClose, onOpenFile, onRevert }) {
  const rows = useMemo(() => diffLines(base, current), [base, current]);
  const [mode, setMode] = useState('inline');
  const [open, setOpen] = useState(() => new Set()); // folds the user opened
  const [at, setAt] = useState(-1);
  const bodyRef = useRef(null);

  // which rows show: changes plus context; the rest fold into gaps
  const { items, changes, added, removed } = useMemo(() => {
    const keep = new Array(rows.length).fill(false);
    let a = 0;
    let r = 0;
    rows.forEach((row, i) => {
      if (row.t === '=') return;
      row.t === '+' ? a++ : r++;
      for (let k = Math.max(0, i - CONTEXT); k <= Math.min(rows.length - 1, i + CONTEXT); k++) keep[k] = true;
    });
    const out = [];
    const starts = [];
    for (let i = 0; i < rows.length; ) {
      if (keep[i] || open.has(i)) {
        if (rows[i].t !== '=' && (i === 0 || rows[i - 1].t === '=')) starts.push(out.length);
        out.push({ row: rows[i], i });
        i++;
      } else {
        let j = i;
        while (j < rows.length && !keep[j]) j++;
        out.push({ gap: j - i, from: i, to: j });
        i = j;
      }
    }
    return { items: out, changes: starts, added: a, removed: r };
  }, [rows, open]);

  const go = (dir) => {
    if (!changes.length) return;
    const next = (((at + dir) % changes.length) + changes.length) % changes.length;
    setAt(next);
    bodyRef.current?.querySelector(`[data-change="${next}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  useEffect(() => {
    const on = (e) => {
      if (e.key === 'F7') {
        e.preventDefault();
        go(e.shiftKey ? -1 : 1);
      } else if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  // pair removed and added lines side by side
  const split = useMemo(() => {
    if (mode !== 'split') return [];
    const out = [];
    for (let k = 0; k < items.length; k++) {
      const it = items[k];
      if (it.gap) {
        out.push(it);
        continue;
      }
      if (it.row.t === '=') {
        out.push({ left: it.row, right: it.row, i: it.i });
        continue;
      }
      const dels = [];
      const adds = [];
      while (k < items.length && !items[k].gap && items[k].row.t !== '=') {
        (items[k].row.t === '-' ? dels : adds).push(items[k]);
        k++;
      }
      k--;
      for (let n = 0; n < Math.max(dels.length, adds.length); n++) out.push({ left: dels[n]?.row || null, right: adds[n]?.row || null, i: (dels[n] || adds[n]).i, first: n === 0 });
    }
    return out;
  }, [items, mode]);

  let changeNo = -1;
  const unchanged = !added && !removed;

  return (
    <div className={`${styles.diffView} ${styles.editor}`} data-theme={prefs.editorTheme} style={{ '--ed-fs': `${prefs.fontSize}px`, '--ed-lh': `${Math.round(prefs.fontSize * 1.62)}px`, '--ed-tab': prefs.tabSize }}>
      <header className={styles.diffHead}>
        <div className={styles.diffTitle}>
          <FileIcon path={path} size={15} />
          <strong>{baseName(path)}</strong>
          <small>{dirName(path)}</small>
          <span className={styles.diffVs}>
            {baseLabel} <i>↔</i> {currentLabel}
          </span>
        </div>
        <div className={styles.diffTools}>
          <span className={styles.diffStat}>
            <b data-kind="add">+{added}</b>
            <b data-kind="del">−{removed}</b>
          </span>
          <button type="button" className={styles.toolBtn} onClick={() => go(-1)} disabled={!changes.length} aria-label="Previous change" title="Previous change (Shift+F7)">
            <ArrowUp size={15} />
          </button>
          <button type="button" className={styles.toolBtn} onClick={() => go(1)} disabled={!changes.length} aria-label="Next change" title="Next change (F7)">
            <ArrowDown size={15} />
          </button>
          <div className={styles.segmented} role="radiogroup" aria-label="Diff layout">
            <button type="button" role="radio" aria-checked={mode === 'inline'} onClick={() => setMode('inline')} title="Inline">
              <Rows2 size={13} /> Inline
            </button>
            <button type="button" role="radio" aria-checked={mode === 'split'} onClick={() => setMode('split')} title="Side by side">
              <Columns2 size={13} /> Split
            </button>
          </div>
          <button type="button" className={styles.diffBtn} onClick={onOpenFile}>
            <FileText size={13} /> Open file
          </button>
          {onRevert && (
            <button type="button" className={styles.diffBtnDanger} onClick={onRevert} disabled={unchanged}>
              <RotateCcw size={13} /> Revert
            </button>
          )}
          <button type="button" className={styles.toolBtn} onClick={onClose} aria-label="Close diff" title="Close (Esc)">
            <X size={15} />
          </button>
        </div>
      </header>

      <div ref={bodyRef} className={styles.diffBody}>
        {unchanged && <p className={styles.diffEmpty}>No differences — the two versions are identical.</p>}

        {mode === 'inline' &&
          items.map((it, k) => {
            if (it.gap)
              return (
                <button key={`g${k}`} type="button" className={styles.diffGap} onClick={() => setOpen((s) => new Set([...s, ...Array.from({ length: it.to - it.from }, (_, n) => it.from + n)]))}>
                  ⋯ {it.gap} unchanged line{it.gap === 1 ? '' : 's'}
                </button>
              );
            const { row, i } = it;
            const first = row.t !== '=' && (i === 0 || rows[i - 1].t === '=');
            if (first) changeNo++;
            return (
              <div key={i} className={styles.dRow} data-t={row.t} data-change={first ? changeNo : undefined} data-current={first && changeNo === at ? 'true' : undefined}>
                <span className={styles.dNo}>{row.a ?? ''}</span>
                <span className={styles.dNo}>{row.b ?? ''}</span>
                <span className={styles.dMark}>{row.t === '+' ? '+' : row.t === '-' ? '−' : ''}</span>
                <code className={styles.dCode}>
                  <Code text={row.text} lang={lang} />
                </code>
              </div>
            );
          })}

        {mode === 'split' &&
          split.map((it, k) => {
            if (it.gap)
              return (
                <button key={`g${k}`} type="button" className={styles.diffGap} onClick={() => setOpen((s) => new Set([...s, ...Array.from({ length: it.to - it.from }, (_, n) => it.from + n)]))}>
                  ⋯ {it.gap} unchanged line{it.gap === 1 ? '' : 's'}
                </button>
              );
            const changed = it.left?.t === '-' || it.right?.t === '+';
            if (it.first) changeNo++;
            return (
              <div key={`${it.i}-${k}`} className={styles.dSplitRow} data-change={it.first ? changeNo : undefined} data-current={it.first && changeNo === at ? 'true' : undefined}>
                <div className={styles.dSide} data-t={changed && it.left ? '-' : it.left ? '=' : 'empty'}>
                  <span className={styles.dNo}>{it.left?.a ?? ''}</span>
                  <code className={styles.dCode}>{it.left && <Code text={it.left.text} lang={lang} />}</code>
                </div>
                <div className={styles.dSide} data-t={changed && it.right ? '+' : it.right ? '=' : 'empty'}>
                  <span className={styles.dNo}>{it.right?.b ?? ''}</span>
                  <code className={styles.dCode}>{it.right && <Code text={it.right.text} lang={lang} />}</code>
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
}
