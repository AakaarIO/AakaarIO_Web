'use client';

/**
 * ProblemsPanel
 * ----------------------------------------
 * Every diagnostic in the workspace (see diagnose() in _lib/editor.js),
 * grouped by file, filterable by severity; click a row to open the file at
 * the problem. The same markers appear as squiggles in the editor, dots in
 * the gutter, counts in the explorer and ticks on the minimap.
 */

import { useState } from 'react';
import { CircleAlert, CircleCheck, Info, TriangleAlert, Wrench } from 'lucide-react';
import { FIX_LABEL, baseName, dirName } from '../_lib/editor';
import { FileIcon } from './icons';
import styles from '../ide.module.css';

const ICON = { error: CircleAlert, warning: TriangleAlert, info: Info };

export default function ProblemsPanel({ groups, onOpen, onFix, onFixAll }) {
  const [show, setShow] = useState({ error: true, warning: true, info: true });
  const count = (sev) => groups.reduce((n, g) => n + g.items.filter((d) => d.severity === sev).length, 0);
  const visible = groups.map((g) => ({ ...g, items: g.items.filter((d) => show[d.severity]) })).filter((g) => g.items.length);
  const total = count('error') + count('warning') + count('info');

  return (
    <div className={styles.problems}>
      <div className={styles.problemsBar} role="group" aria-label="Filter problems">
        {['error', 'warning', 'info'].map((sev) => {
          const I = ICON[sev];
          return (
            <button key={sev} type="button" aria-pressed={show[sev]} data-sev={sev} onClick={() => setShow((s) => ({ ...s, [sev]: !s[sev] }))}>
              <I size={12} /> {count(sev)} {sev === 'info' ? 'info' : `${sev}s`}
            </button>
          );
        })}
      </div>
      {!total && (
        <p className={styles.problemsEmpty}>
          <CircleCheck size={15} /> No problems detected in the workspace — types, brackets and imports are clean.
        </p>
      )}
      {total > 0 && !visible.length && <p className={styles.problemsEmpty}>Nothing matches the filters.</p>}
      {visible.map((g) => (
        <section key={g.path} className={styles.problemGroup}>
          <h3>
            <FileIcon path={g.path} size={13} />
            <span>{baseName(g.path)}</span>
            <small>{dirName(g.path)}</small>
            <b>{g.items.length}</b>
            {g.items.some((d) => d.fix && d.fix !== 'console') && (
              <button type="button" className={styles.fixAllBtn} onClick={() => onFixAll(g.path)} title="Apply every safe quick fix in this file">
                <Wrench size={12} /> Fix all
              </button>
            )}
          </h3>
          <ul>
            {g.items.map((d, i) => {
              const I = ICON[d.severity];
              return (
                <li key={i} className={styles.problemRow}>
                  <button type="button" data-sev={d.severity} onClick={() => onOpen(g.path, d.line, d.col)}>
                    <I size={13} />
                    <span>{d.message}</span>
                    <small>
                      {d.source} · [{d.line}, {d.col}]
                    </small>
                  </button>
                  {d.fix && (
                    <button type="button" className={styles.quickFix} onClick={() => onFix(g.path, d)} title="Apply this quick fix">
                      <Wrench size={11} /> {FIX_LABEL[d.fix]}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
