'use client';

/**
 * Terminal
 * ----------------------------------------
 * A shell for the workspace. Commands run against the generated project
 * (see runCommand in ../page.js): help, ls, cat, git status/log, npm run
 * dev/build/test, prisma migrate, env, clear. ↑/↓ walk the history.
 */

import { useEffect, useRef, useState } from 'react';
import styles from '../code.module.css';

export default function Terminal({ lines, prompt, onCommand, busy }) {
  const [value, setValue] = useState('');
  const [history, setHistory] = useState([]);
  const [cursor, setCursor] = useState(-1);
  const endRef = useRef(null);
  const inputRef = useRef(null);

  // Follow the output without scrolling the page itself.
  useEffect(() => {
    const box = endRef.current?.closest('[data-scroll]') || endRef.current?.parentElement?.parentElement;
    if (box) box.scrollTop = box.scrollHeight;
  }, [lines.length]);

  const submit = (e) => {
    e.preventDefault();
    const cmd = value.trim();
    setValue('');
    setCursor(-1);
    if (!cmd) return;
    setHistory((h) => [cmd, ...h].slice(0, 50));
    onCommand(cmd);
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowUp' && history.length) {
      e.preventDefault();
      const next = Math.min(cursor + 1, history.length - 1);
      setCursor(next);
      setValue(history[next]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = cursor - 1;
      setCursor(next);
      setValue(next < 0 ? '' : history[next]);
    }
  };

  return (
    <div className={styles.term} onClick={() => inputRef.current?.focus()}>
      {lines.map((l, i) => (
        <p key={i} className={styles[`term_${l.kind}`] || undefined}>
          {l.kind === 'in' ? (
            <>
              <span className={styles.termPrompt}>{prompt}</span> {l.text}
            </>
          ) : (
            l.text
          )}
        </p>
      ))}
      <form onSubmit={submit} className={styles.termLine}>
        <label htmlFor="term-input" className={styles.termPrompt}>
          {prompt}
        </label>
        <input
          id="term-input"
          ref={inputRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
          spellCheck={false}
          autoComplete="off"
          disabled={busy}
          placeholder={busy ? 'running…' : 'type a command — try "help"'}
        />
      </form>
      <span ref={endRef} />
    </div>
  );
}
