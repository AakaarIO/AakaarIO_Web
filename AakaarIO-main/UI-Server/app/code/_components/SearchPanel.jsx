'use client';

/**
 * SearchPanel — search across every file (Ctrl+Shift+F)
 * ----------------------------------------
 * Query with Aa (match case) · ab (whole word) · .* (regex); results grouped
 * per file with the match marked, click to open the file at that line.
 * Replace all rewrites every match (a toast says how many). A "files to
 * include" filter takes a path fragment or a glob like *.tsx.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { CaseSensitive, ChevronDown, ChevronRight, Regex, Replace, WholeWord, X } from 'lucide-react';
import { baseName, dirName, findInFiles, replaceInText } from '../_lib/editor';
import { FileIcon } from './icons';
import styles from '../ide.module.css';

const globToRe = (g) => {
  try {
    return new RegExp(g.trim().replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '§').replace(/\*/g, '[^/]*').replace(/§/g, '.*').replace(/\?/g, '.'), 'i');
  } catch {
    return null;
  }
};

export default function SearchPanel({ contents, onOpen, onReplace, onNotify, seed }) {
  const [q, setQ] = useState('');
  const [repl, setRepl] = useState('');
  const [showRepl, setShowRepl] = useState(false);
  const [opts, setOpts] = useState({ caseSensitive: false, wholeWord: false, regex: false });
  const [include, setInclude] = useState('');
  const [closed, setClosed] = useState(() => new Set());
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [seed?.n]);
  useEffect(() => {
    if (seed?.text) setQ(seed.text);
  }, [seed?.n]);

  const results = useMemo(() => {
    if (!q) return [];
    const inc = include.trim() ? (include.includes('*') ? globToRe(include) : null) : null;
    const pool = Object.fromEntries(
      Object.entries(contents).filter(([p]) => {
        if (!include.trim()) return true;
        return inc ? inc.test(p) || inc.test(baseName(p)) : p.toLowerCase().includes(include.trim().toLowerCase());
      }),
    );
    return findInFiles(pool, q, opts);
  }, [q, opts, include, contents]);

  const total = results.reduce((n, r) => n + r.matches.length, 0);
  const toggle = (k) => setOpts((o) => ({ ...o, [k]: !o[k] }));

  const replaceAll = () => {
    if (!total) return;
    let count = 0;
    const changes = {};
    for (const r of results) {
      const { text, count: c } = replaceInText(contents[r.path], q, repl, opts);
      if (c) {
        changes[r.path] = text;
        count += c;
      }
    }
    onReplace(changes);
    onNotify(`Replaced ${count} occurrence${count === 1 ? '' : 's'} in ${Object.keys(changes).length} file${Object.keys(changes).length === 1 ? '' : 's'}`, 'ok');
  };

  const marked = (m) => {
    const t = m.text;
    const lead = t.length - t.trimStart().length;
    const cut = Math.max(0, m.start - 24 - lead) ? m.start - 24 : lead;
    const from = Math.max(lead, cut);
    return (
      <>
        {from > lead && '…'}
        {t.slice(from, m.start)}
        <mark>{t.slice(m.start, m.end)}</mark>
        {t.slice(m.end, m.end + 70)}
      </>
    );
  };

  return (
    <div className={styles.searchPanel}>
      <div className={styles.sideTitle}>
        <h2>Search</h2>
      </div>
      <div className={styles.searchForm}>
        <button type="button" className={styles.searchExpand} onClick={() => setShowRepl((s) => !s)} aria-expanded={showRepl} aria-label="Toggle replace">
          {showRepl ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </button>
        <div className={styles.searchRows}>
          <div className={styles.searchField2}>
            <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search all files" spellCheck={false} />
            <button type="button" aria-pressed={opts.caseSensitive} onClick={() => toggle('caseSensitive')} title="Match case" aria-label="Match case">
              <CaseSensitive size={14} />
            </button>
            <button type="button" aria-pressed={opts.wholeWord} onClick={() => toggle('wholeWord')} title="Whole word" aria-label="Whole word">
              <WholeWord size={14} />
            </button>
            <button type="button" aria-pressed={opts.regex} onClick={() => toggle('regex')} title="Regular expression" aria-label="Regular expression">
              <Regex size={14} />
            </button>
          </div>
          {showRepl && (
            <div className={styles.searchField2}>
              <input value={repl} onChange={(e) => setRepl(e.target.value)} placeholder="Replace" aria-label="Replace with" spellCheck={false} />
              <button type="button" onClick={replaceAll} disabled={!total} title="Replace all" aria-label="Replace all">
                <Replace size={14} />
              </button>
            </div>
          )}
          <div className={styles.searchField2}>
            <input value={include} onChange={(e) => setInclude(e.target.value)} placeholder="Files to include (e.g. *.tsx, server/)" aria-label="Files to include" spellCheck={false} />
            {include && (
              <button type="button" onClick={() => setInclude('')} aria-label="Clear files filter">
                <X size={13} />
              </button>
            )}
          </div>
        </div>
      </div>

      {q && (
        <p className={styles.searchSummary} role="status">
          {total ? `${total} result${total === 1 ? '' : 's'} in ${results.length} file${results.length === 1 ? '' : 's'}` : 'No results found.'}
        </p>
      )}

      <ul className={styles.results}>
        {results.map((r) => {
          const shut = closed.has(r.path);
          return (
            <li key={r.path}>
              <button
                type="button"
                className={styles.resultFile}
                aria-expanded={!shut}
                onClick={() =>
                  setClosed((s) => {
                    const n = new Set(s);
                    n.has(r.path) ? n.delete(r.path) : n.add(r.path);
                    return n;
                  })
                }
              >
                {shut ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                <FileIcon path={r.path} size={14} />
                <span>{baseName(r.path)}</span>
                <small>{dirName(r.path)}</small>
                <b>{r.matches.length}</b>
              </button>
              {!shut && (
                <ul>
                  {r.matches.slice(0, 80).map((m, i) => (
                    <li key={i}>
                      <button type="button" className={styles.resultLine} onClick={() => onOpen(r.path, m.line, m.start + 1)} title={`${r.path}:${m.line}`}>
                        <span>{marked(m)}</span>
                        <small>{m.line}</small>
                      </button>
                    </li>
                  ))}
                  {r.matches.length > 80 && <li className={styles.sideEmpty}>…and {r.matches.length - 80} more</li>}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
