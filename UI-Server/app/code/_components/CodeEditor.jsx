'use client';

/**
 * CodeEditor
 * ----------------------------------------
 * File tabs over an editable, highlighted source view: a transparent
 * textarea sits exactly on top of the highlighted text, so typing, selection
 * and undo are the browser's own while the colours stay live. While an
 * agent is writing a file, the view is read-only and the text types in.
 */

import { useMemo } from 'react';
import { X } from 'lucide-react';
import { highlightLine, languageOf } from './highlight';
import styles from '../code.module.css';

const base = (p) => p.split('/').pop();

export default function CodeEditor({ tabs, active, onSelect, onClose, content, onChange, writing = null, modified }) {
  const lang = languageOf(active || '');
  const shown = writing != null ? content.slice(0, writing) : content;
  const lines = useMemo(() => shown.split('\n'), [shown]);
  const widest = useMemo(() => lines.reduce((n, l) => Math.max(n, l.length), 0), [lines]);
  const cursor = writing != null ? lines.length - 1 : -1;

  const onKeyDown = (e) => {
    if (e.key !== 'Tab') return;
    e.preventDefault();
    const el = e.target;
    const { selectionStart: a, selectionEnd: b } = el;
    const next = `${content.slice(0, a)}  ${content.slice(b)}`;
    onChange(next);
    requestAnimationFrame(() => {
      el.selectionStart = el.selectionEnd = a + 2;
    });
  };

  return (
    <div className={styles.code}>
      <div className={styles.fileTabs} role="tablist">
        {tabs.map((t) => (
          <span key={t} className={`${styles.fileTab} ${t === active ? styles.fileTabActive : ''}`} role="tab" aria-selected={t === active}>
            <button type="button" onClick={() => onSelect(t)} title={t}>
              {base(t)}
              {modified?.has(t) && <i className={styles.dirty} aria-label="modified" />}
            </button>
            {tabs.length > 1 && (
              <button type="button" className={styles.tabClose} onClick={() => onClose(t)} aria-label={`Close ${base(t)}`}>
                <X size={11} />
              </button>
            )}
          </span>
        ))}
      </div>

      <div className={styles.codeScroll}>
        <div className={styles.codeInner} style={{ minWidth: `calc(${widest + 2}ch + 56px)` }}>
          <div className={styles.gutter} aria-hidden="true">
            {lines.map((_, i) => (
              <span key={i} className={i === cursor ? styles.gutterNow : undefined}>
                {i + 1}
              </span>
            ))}
          </div>
          <div className={styles.codeText}>
            <pre className={styles.codePre} aria-hidden={writing == null}>
              {lines.map((line, i) => (
                <div key={i} className={`${styles.codeLine} ${i === cursor ? styles.codeLineCurrent : ''}`}>
                  {highlightLine(line, lang).map(([cls, text], j) => (
                    <span key={j} className={cls ? styles[cls] : undefined}>
                      {text}
                    </span>
                  ))}
                  {i === cursor && <span className={styles.caret} />}
                  {'\n'}
                </div>
              ))}
            </pre>
            {writing == null && (
              <textarea
                className={styles.codeInput}
                value={content}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={onKeyDown}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                aria-label={`Edit ${active}`}
                rows={lines.length}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
