'use client';

/**
 * DiscoveryChat
 * ----------------------------------------
 * Blueprint.io's discovery conversation, inside the Blueprint.io panel.
 * Reads like a chat with a product architect: each question (with the
 * topic it covers and why it matters) and your answer stay in the thread;
 * the current question offers tap-able answers — several at once where
 * that makes sense — a typed answer, or Skip. A meter shows how many of the
 * topics are covered; once enough are, "Create the plan" runs the final
 * analysis. After that the panel shows the analysis steps, then the plan.
 */

import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ArrowRight, Check, FileText, Pencil, RefreshCw, SkipForward, Sparkles, X } from 'lucide-react';
import styles from '../prompt-entry.module.css';
import { MIN_TOPICS_TO_PLAN, TOPIC_LABEL } from './discovery';
import { PLAN_STEPS } from './blueprint';
import { EASE, prefersReducedMotion, useIsoLayoutEffect } from './motion';

function Question({ q, disabled, onAnswer, onSkip }) {
  const [picked, setPicked] = useState(() => (q.multi ? q.options.filter((o) => o.selected).map((o) => o.label) : []));
  const [typing, setTyping] = useState(false);
  const [custom, setCustom] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    if (typing) inputRef.current?.focus();
  }, [typing]);

  const toggle = (label) => setPicked((p) => (p.includes(label) ? p.filter((x) => x !== label) : [...p, label]));

  return (
    <div className={styles.dcAsk} data-dc-new>
      <div className={styles.dcBubbleAi}>
        <span className={styles.dcTopic}>{TOPIC_LABEL[q.topic] || 'Question'}</span>
        <p className={styles.dcQ} id={`dc-q-${q.topic}`}>
          {q.question}
        </p>
        {q.why && <p className={styles.dcWhy}>{q.why}</p>}
      </div>

      <div className={styles.dcOptions} role="group" aria-labelledby={`dc-q-${q.topic}`}>
        {q.options.map((o) =>
          q.multi ? (
            <button
              key={o.label}
              type="button"
              role="checkbox"
              aria-checked={picked.includes(o.label)}
              className={styles.dcOption}
              data-on={picked.includes(o.label) ? 'true' : 'false'}
              onClick={() => toggle(o.label)}
              disabled={disabled}
            >
              <span className={styles.dcCheck} aria-hidden="true">
                {picked.includes(o.label) && <Check size={11} strokeWidth={3} />}
              </span>
              {o.label}
            </button>
          ) : (
            <button key={o.label} type="button" className={styles.dcOption} onClick={() => onAnswer(o)} disabled={disabled}>
              {o.label}
              <ArrowRight size={13} aria-hidden="true" className={styles.dcArrow} />
            </button>
          )
        )}
      </div>

      {q.multi && (
        <button type="button" className={styles.dcContinue} onClick={() => onAnswer(null, null, picked)} disabled={disabled}>
          Continue with {picked.length || 'none'}
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      )}

      {typing ? (
        <form
          className={styles.fuCustom}
          onSubmit={(e) => {
            e.preventDefault();
            if (custom.trim()) onAnswer(null, custom);
          }}
        >
          <label htmlFor="dc-custom" className={styles.srOnly}>
            Your own answer
          </label>
          <input
            id="dc-custom"
            ref={inputRef}
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setTyping(false)}
            placeholder="Type your answer…"
            maxLength={240}
            disabled={disabled}
          />
          <button type="submit" className={styles.send} disabled={!custom.trim() || disabled} aria-label="Send answer">
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </form>
      ) : null}

      <div className={styles.fuFoot}>
        {!typing && (
          <button type="button" className={styles.bpLink} onClick={() => setTyping(true)} disabled={disabled}>
            <Pencil size={12} aria-hidden="true" /> Answer in my words
          </button>
        )}
        <button type="button" className={styles.bpLink} onClick={onSkip} disabled={disabled}>
          <SkipForward size={12} aria-hidden="true" /> Skip
        </button>
        <span className={styles.fuSource}>{q.source === 'agent' ? 'Blueprint AI' : 'Built-in question'}</span>
      </div>
    </div>
  );
}

export default function DiscoveryChat({ session, disabled, onViewPlan, spotlight = false }) {
  const { current, qStatus, answers, coverage, canFinish, plan } = session;
  const threadRef = useRef(null);
  const busy = disabled || plan.status === 'analysing';

  // Newest message slides up; the thread follows it.
  useIsoLayoutEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    const fresh = el.querySelectorAll('[data-dc-new]');
    if (!fresh.length || prefersReducedMotion()) return;
    gsap.fromTo(fresh, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.4, ease: EASE.outQuart });
  }, [current?.topic, qStatus, answers.length]);

  if (qStatus === 'idle' && plan.status === 'idle') return null;

  // ─── Final analysis ───
  if (plan.status === 'analysing') {
    return (
      <section className={styles.dcCard} aria-live="polite" data-bp-block>
        <div className={styles.dcHead}>
          <Sparkles size={15} aria-hidden="true" />
          <span>Analysing your project</span>
        </div>
        <ol className={styles.progressSteps}>
          {PLAN_STEPS.map((label, i) => {
            const state = i < plan.step ? 'done' : i === plan.step ? 'active' : 'todo';
            return (
              <li key={label} data-state={state}>
                <span className={styles.stepIcon} aria-hidden="true">
                  {state === 'done' && <Check size={14} />}
                  {state === 'active' && <span className={styles.miniSpinner} />}
                  {state === 'todo' && <i />}
                </span>
                {label}
              </li>
            );
          })}
        </ol>
      </section>
    );
  }

  // ─── Plan ready ───
  if (plan.status === 'ready' || plan.status === 'stale') {
    const p = plan.data;
    return (
      <section className={styles.dcCard} data-bp-block>
        <div className={styles.dcHead}>
          {plan.status === 'ready' ? <Check size={15} aria-hidden="true" /> : <RefreshCw size={15} aria-hidden="true" />}
          <span>{plan.status === 'ready' ? 'Project plan ready' : 'Your answers changed'}</span>
        </div>
        <p className={styles.dcPlanName}>{p.name}</p>
        <ul className={styles.dcStats}>
          <li>
            <b>{p.pages.length}</b> screens
          </li>
          <li>
            <b>{p.dev.entities.length}</b> tables
          </li>
          <li>
            <b>{p.dev.endpoints.length}</b> API routes
          </li>
          <li>
            <b>{p.roadmap.length}</b> phases
          </li>
        </ul>
        <div className={styles.dcPlanActions}>
          <button type="button" className={styles.dcContinue} onClick={onViewPlan}>
            <FileText size={14} aria-hidden="true" /> View the full plan
          </button>
          {plan.status === 'stale' && (
            <button type="button" className={styles.bpLink} onClick={session.finish}>
              <RefreshCw size={12} aria-hidden="true" /> Update the plan
            </button>
          )}
        </div>
        <details className={styles.dcRecap}>
          <summary>Your answers ({answers.length})</summary>
          <ul className={styles.fuAnswers}>
            {answers.map((a) => (
              <li key={a.topic}>
                <span className={styles.fuAnswerText}>
                  <span className={styles.fuAnswerQ}>{TOPIC_LABEL[a.topic]}</span>
                  <span className={styles.fuAnswerA}>{a.answer}</span>
                </span>
                <button
                  type="button"
                  className={styles.toolChipX}
                  onClick={() => session.removeAnswer(a.topic)}
                  aria-label={`Remove your answer about ${TOPIC_LABEL[a.topic]}`}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </details>
      </section>
    );
  }

  // ─── Discovery ───
  const pct = coverage.total ? Math.round((coverage.covered / coverage.total) * 100) : 0;
  const left = Math.max(0, MIN_TOPICS_TO_PLAN - answers.length);
  return (
    <section
      id="blueprint-followup"
      className={styles.dcCard}
      data-spotlight={spotlight ? 'true' : undefined}
      aria-label="Blueprint discovery"
      data-bp-block
    >
      <div className={styles.dcHead}>
        <Sparkles size={15} aria-hidden="true" />
        <span>Discovery</span>
        <span className={styles.dcCoverage} title="Topics covered">
          {coverage.covered}/{coverage.total} topics
        </span>
      </div>
      <div className={styles.dcMeter} aria-hidden="true">
        <span style={{ transform: `scaleX(${pct / 100})` }} />
      </div>

      <div ref={threadRef} className={styles.dcThread} aria-live="polite">
        {answers.map((a) => (
          <div key={a.topic} className={styles.dcPair}>
            <div className={styles.dcBubbleAi}>
              <span className={styles.dcTopic}>{TOPIC_LABEL[a.topic]}</span>
              <p className={styles.dcQ}>{a.question}</p>
            </div>
            <div className={styles.dcBubbleMe}>
              <span>{a.answer}</span>
              <button
                type="button"
                className={styles.dcUndo}
                onClick={() => session.removeAnswer(a.topic)}
                aria-label={`Change your answer about ${TOPIC_LABEL[a.topic]}`}
                disabled={busy}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </div>
          </div>
        ))}

        {qStatus === 'loading' && (
          <div className={styles.dcBubbleAi} data-dc-new>
            <span className={styles.fuDots} aria-label="Thinking">
              <i />
              <i />
              <i />
            </span>
          </div>
        )}

        {current && (
          <Question
            key={current.topic}
            q={current}
            disabled={busy}
            onAnswer={(option, text, picked) => session.answer(current, option, text, picked)}
            onSkip={session.skip}
          />
        )}

        {qStatus === 'done' && (
          <div className={styles.dcBubbleAi} data-dc-new>
            <p className={styles.dcQ}>That’s everything I need. Create the plan when you’re ready.</p>
            {session.skipped.length > 0 && (
              <button type="button" className={styles.bpLink} onClick={session.askMore}>
                <Pencil size={12} aria-hidden="true" /> Go back to the {session.skipped.length} skipped
              </button>
            )}
          </div>
        )}
      </div>

      <div className={styles.dcFinish}>
        <button type="button" className={styles.dcFinishBtn} onClick={session.finish} disabled={!canFinish || busy}>
          <Sparkles size={15} aria-hidden="true" />
          Create the plan
        </button>
        <p className={styles.bpHint}>
          {canFinish
            ? qStatus === 'done'
              ? 'All topics covered.'
              : 'Enough to plan — more answers make it sharper.'
            : `Answer ${left} more to create the plan.`}
        </p>
      </div>
    </section>
  );
}
