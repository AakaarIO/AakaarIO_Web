'use client';

/**
 * RightPanel
 * ----------------------------------------
 * Two tabs on the right of the Code section:
 *  - Assistant: the AI coding assistant. It works on this workspace —
 *    adds pages, explains the open file, runs the tests, shows the schema
 *    or the API — through the page's `onAsk`.
 *  - Context: everything the code was built from, in order — the prompt,
 *    the Blueprint.io answers, the plan, the Canvas.io screens and the final
 *    requirements — with links back to the plan and the canvas.
 */

import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Bot, FileText, Layout, PanelRightClose } from 'lucide-react';
import { TOPIC_LABEL } from '@/app/prompt-entry/_components/discovery';
import styles from '../code.module.css';

const SUGGESTIONS = ['Add a Deals page', 'Explain this file', 'Show the database schema', 'Run the tests', 'List the API routes'];

function Assistant({ messages, onAsk, busy }) {
  const [value, setValue] = useState('');
  const endRef = useRef(null);
  // Follow the newest message without scrolling the page itself.
  useEffect(() => {
    const box = endRef.current?.parentElement;
    if (box) box.scrollTop = box.scrollHeight;
  }, [messages.length, busy]);
  const send = (text) => {
    const t = (text ?? value).trim();
    if (!t || busy) return;
    setValue('');
    onAsk(t);
  };
  return (
    <div className={styles.assist}>
      <div className={styles.assistThread}>
        {messages.map((m, i) => (
          <div key={i} className={m.role === 'user' ? styles.msgMe : styles.msgAi}>
            {m.role !== 'user' && (
              <span className={styles.msgIcon} aria-hidden="true">
                <Bot size={12} />
              </span>
            )}
            <p>{m.text}</p>
          </div>
        ))}
        {busy && (
          <div className={styles.msgAi}>
            <span className={styles.msgIcon} aria-hidden="true">
              <Bot size={12} />
            </span>
            <p className={styles.typingDots}>
              <i />
              <i />
              <i />
            </p>
          </div>
        )}
        <span ref={endRef} />
      </div>
      <div className={styles.suggest}>
        {SUGGESTIONS.map((s) => (
          <button key={s} type="button" onClick={() => send(s)} disabled={busy}>
            {s}
          </button>
        ))}
      </div>
      <form
        className={styles.assistInput}
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <label htmlFor="assist-input" className={styles.srOnly}>
          Ask the coding assistant
        </label>
        <textarea
          id="assist-input"
          rows={2}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder="Ask for a change, or about the code…"
        />
        <button type="submit" aria-label="Send" disabled={!value.trim() || busy}>
          <ArrowUp size={15} />
        </button>
      </form>
    </div>
  );
}

function Context({ ws, onOpenPlan, onOpenCanvas }) {
  const { plan, prompt, canvas } = ws;
  return (
    <ol className={styles.chain}>
      <li>
        <span className={styles.chainStep}>1 · Prompt</span>
        <blockquote>{prompt}</blockquote>
      </li>
      <li>
        <span className={styles.chainStep}>2 · Blueprint.io</span>
        {plan.answers.length ? (
          <dl className={styles.chainAnswers}>
            {plan.answers.map((a) => (
              <div key={a.topic}>
                <dt>{TOPIC_LABEL[a.topic] || a.topic}</dt>
                <dd>{a.answer}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className={styles.chainDim}>No discovery answers — the plan uses sensible defaults.</p>
        )}
      </li>
      <li>
        <span className={styles.chainStep}>3 · Plan</span>
        <p>
          <b>{plan.name}</b> · {plan.pages.length} screens · {plan.dev.entities.length} tables · {plan.dev.endpoints.length} API routes
        </p>
        <button type="button" className={styles.linkBtn} onClick={onOpenPlan}>
          <FileText size={12} /> Open the full plan
        </button>
      </li>
      <li>
        <span className={styles.chainStep}>4 · Canvas.io</span>
        {canvas?.screens?.length ? (
          <ul className={styles.chainScreens}>
            {canvas.screens.map((s) => (
              <li key={s.id}>
                {s.name}
                <small>{s.parts} parts</small>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.chainDim}>No canvas design yet — screens follow the plan.</p>
        )}
        <button type="button" className={styles.linkBtn} onClick={onOpenCanvas}>
          <Layout size={12} /> Back to Canvas.io
        </button>
      </li>
      <li>
        <span className={styles.chainStep}>5 · Final requirements</span>
        <ul className={styles.chainReqs}>
          {plan.requirements.functional.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </li>
    </ol>
  );
}

export default function RightPanel({ ws, messages, onAsk, busy, onOpenPlan, onOpenCanvas, onHide }) {
  const [tab, setTab] = useState('assistant');
  return (
    <aside className={`${styles.panel} ${styles.right}`} aria-label="Assistant and context">
      <div className={styles.rightHead}>
        <div className={styles.segTabs} role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'assistant'} onClick={() => setTab('assistant')}>
            AI Assistant
          </button>
          <button type="button" role="tab" aria-selected={tab === 'context'} onClick={() => setTab('context')}>
            Context
          </button>
        </div>
        <button type="button" className={styles.iconBtn} onClick={onHide} aria-label="Hide panel">
          <PanelRightClose size={15} />
        </button>
      </div>
      <div className={styles.rightBody}>
        {tab === 'assistant' ? <Assistant messages={messages} onAsk={onAsk} busy={busy} /> : <Context ws={ws} onOpenPlan={onOpenPlan} onOpenCanvas={onOpenCanvas} />}
      </div>
    </aside>
  );
}
