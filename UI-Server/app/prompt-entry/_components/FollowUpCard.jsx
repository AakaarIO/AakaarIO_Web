'use client';

/**
 * FollowUpCard
 * ----------------------------------------
 * The Blueprint AI's follow-up questions, one at a time, inside the
 * Blueprint.io panel. Each question has tap-able answers, an "Other" box
 * for a typed answer, and Skip. The card slides to the next question
 * (GSAP); once all are answered it shows a short recap with the answers,
 * each removable, and an "Ask me more" option.
 */

import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ArrowRight, Check, MessageSquareText, Pencil, SkipForward, X } from 'lucide-react';
import styles from '../prompt-entry.module.css';
import { EASE, prefersReducedMotion, useIsoLayoutEffect } from './motion';

export default function FollowUpCard({ session, disabled }) {
  const { current, questions, index, qStatus, qSource, answers } = session;
  const cardRef = useRef(null);
  const inputRef = useRef(null);
  const [custom, setCustom] = useState('');
  const [typing, setTyping] = useState(false);

  // New question slides in from the right.
  useIsoLayoutEffect(() => {
    if (!cardRef.current || prefersReducedMotion()) return;
    gsap.fromTo(
      cardRef.current.querySelectorAll('[data-q-anim]'),
      { opacity: 0, x: 16 },
      { opacity: 1, x: 0, duration: 0.4, stagger: 0.04, ease: EASE.outQuart }
    );
  }, [current?.id, qStatus]);

  useEffect(() => {
    setCustom('');
    setTyping(false);
  }, [current?.id]);

  useEffect(() => {
    if (typing) inputRef.current?.focus();
  }, [typing]);

  // Current question slides out to the left before the next one comes in.
  const leave = (then) => {
    if (!cardRef.current || prefersReducedMotion()) {
      then();
      return;
    }
    gsap.to(cardRef.current.querySelectorAll('[data-q-anim]'), {
      opacity: 0,
      x: -16,
      duration: 0.2,
      stagger: 0.02,
      ease: EASE.inQuart,
      onComplete: then,
    });
  };

  if (qStatus === 'idle') return null;

  if (qStatus === 'loading') {
    return (
      <section className={styles.fuCard} aria-live="polite" data-bp-block>
        <div className={styles.fuHead}>
          <MessageSquareText size={15} aria-hidden="true" />
          <span>Blueprint AI</span>
        </div>
        <div className={styles.fuThinking}>
          <span className={styles.fuDots} aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          Thinking of a few questions…
        </div>
      </section>
    );
  }

  if (qStatus === 'done' || !current) {
    return (
      <section ref={cardRef} className={styles.fuCard} aria-labelledby="fu-done" data-bp-block>
        <div className={styles.fuHead} data-q-anim>
          <Check size={15} aria-hidden="true" />
          <span id="fu-done">{answers.length ? 'Thanks — the blueprint is updated' : 'No more questions'}</span>
        </div>
        {answers.length > 0 && (
          <ul className={styles.fuAnswers} data-q-anim>
            {answers.map((a) => (
              <li key={a.id}>
                <span className={styles.fuAnswerText}>
                  <span className={styles.fuAnswerQ}>{a.question}</span>
                  <span className={styles.fuAnswerA}>{a.answer}</span>
                </span>
                <button
                  type="button"
                  className={styles.toolChipX}
                  onClick={() => session.removeAnswer(a.id)}
                  aria-label={`Remove your answer to “${a.question}”`}
                  disabled={disabled}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className={styles.fuMore} onClick={session.askMore} disabled={disabled} data-q-anim>
          <Pencil size={13} aria-hidden="true" /> Ask me more questions
        </button>
      </section>
    );
  }

  const pick = (option) => leave(() => session.answer(current, option));
  const submitCustom = (e) => {
    e.preventDefault();
    const text = custom.trim();
    if (!text) return;
    leave(() => session.answer(current, null, text));
  };

  return (
    <section ref={cardRef} className={styles.fuCard} aria-labelledby="fu-question" data-bp-block>
      <div className={styles.fuHead}>
        <MessageSquareText size={15} aria-hidden="true" />
        <span>Blueprint AI asks</span>
        <span className={styles.fuProgress} aria-label={`Question ${index + 1} of ${questions.length}`}>
          {questions.map((q, i) => (
            <i key={q.id} data-state={i < index ? 'done' : i === index ? 'now' : 'todo'} />
          ))}
        </span>
      </div>

      <p className={styles.fuQuestion} id="fu-question" data-q-anim>
        {current.question}
      </p>
      {current.why && (
        <p className={styles.fuWhy} data-q-anim>
          {current.why}
        </p>
      )}

      <div className={styles.fuOptions} role="group" aria-labelledby="fu-question" data-q-anim>
        {current.options.map((o) => (
          <button key={o.label} type="button" className={styles.fuOption} onClick={() => pick(o)} disabled={disabled}>
            {o.label}
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        ))}
      </div>

      {current.allow_custom !== false &&
        (typing ? (
          <form className={styles.fuCustom} onSubmit={submitCustom} data-q-anim>
            <label htmlFor="fu-custom" className={styles.srOnly}>
              Your own answer
            </label>
            <input
              id="fu-custom"
              ref={inputRef}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setTyping(false)}
              placeholder="Type your answer…"
              maxLength={200}
              disabled={disabled}
            />
            <button type="submit" className={styles.send} disabled={!custom.trim() || disabled} aria-label="Send answer">
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </form>
        ) : null)}

      <div className={styles.fuFoot} data-q-anim>
        {current.allow_custom !== false && !typing && (
          <button type="button" className={styles.bpLink} onClick={() => setTyping(true)} disabled={disabled}>
            <Pencil size={12} aria-hidden="true" /> Something else
          </button>
        )}
        <button type="button" className={styles.bpLink} onClick={() => leave(session.skip)} disabled={disabled}>
          <SkipForward size={12} aria-hidden="true" /> Skip
        </button>
        {qSource === 'builtin' && <span className={styles.fuSource}>Built-in question</span>}
      </div>
    </section>
  );
}
