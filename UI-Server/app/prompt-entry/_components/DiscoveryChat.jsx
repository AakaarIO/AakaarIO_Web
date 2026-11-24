'use client';

/**
 * DiscoveryChat
 * ----------------------------------------
 * Blueprint.io's discovery conversation, inside the Blueprint.io panel (the
 * Build page's right side). Reads like a chat with a product architect:
 *
 *   stages      Business · Audience · Design · Features · Technical · Review —
 *               each fills as its topics become known (answered, decided by
 *               the AI on request, or read from the description); never a
 *               timer or a fixed count
 *   brief       "What I know so far" — business type, goal, audience,
 *               design, features, technical — live, each line marked with
 *               where it came from, each editable
 *   assumptions what the description already settled is shown, not asked:
 *               confirm it or change it
 *   question    one at a time, why it matters, suggested answers (several
 *               where that makes sense), your own words, "Let AI decide"
 *               where the choice is safe to delegate, Skip for optional
 *               ones, Back / Edit for earlier answers
 *   review      the project specification — what you said vs. assumptions —
 *               to edit or approve before the plan is made (offered when
 *               there's something to look at; straightforward requests go
 *               straight to the plan)
 *
 * After that: the analysis steps, then the plan.
 */

import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ArrowLeft, ArrowRight, Check, ClipboardCheck, FileText, Pencil, RefreshCw, SkipForward, Sparkles, Wand2, X } from 'lucide-react';
import styles from '../prompt-entry.module.css';
import { STAGES, STAGE_LABEL, TOPIC_LABEL } from './discovery';
import { PLAN_STEPS, PRODUCT_TYPES } from './blueprint';
import { SOURCE_LABEL } from './spec';
import { EASE, prefersReducedMotion, useIsoLayoutEffect } from './motion';

function Source({ source }) {
  if (!source || source === 'you') return null;
  return (
    <span className={styles.dcSrc} data-src={source}>
      {SOURCE_LABEL[source] || source}
    </span>
  );
}

function Question({ q, disabled, canBack, onAnswer, onSkip, onDelegate, onBack, onCancelEdit }) {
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
        <span className={styles.dcTopic}>
          {STAGE_LABEL[q.category] ? `${STAGE_LABEL[q.category]} · ` : ''}
          {TOPIC_LABEL[q.topic] || 'Question'}
          <span className={styles.dcReq} data-req={q.required ? 'true' : 'false'}>
            {q.required ? 'needed' : 'optional'}
          </span>
        </span>
        <p className={styles.dcQ} id={`dc-q-${q.topic}`}>
          {q.question}
        </p>
        {q.why && <p className={styles.dcWhy}>{q.why}</p>}
        {q.editing && (
          <p className={styles.dcEditing}>
            Editing{q.previous ? ` — was “${q.previous}”` : ''}.{' '}
            <button type="button" className={styles.bpLink} onClick={onCancelEdit} disabled={disabled}>
              Keep it
            </button>
          </p>
        )}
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
            <button key={o.label} type="button" className={styles.dcOption} onClick={() => onAnswer(o)} disabled={disabled} data-previous={q.previous === o.label ? 'true' : undefined}>
              {o.label}
              {o.recommended && <span className={styles.dcRec}>recommended</span>}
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
        {canBack && !q.editing && (
          <button type="button" className={styles.bpLink} onClick={onBack} disabled={disabled}>
            <ArrowLeft size={12} aria-hidden="true" /> Back
          </button>
        )}
        {!typing && (
          <button type="button" className={styles.bpLink} onClick={() => setTyping(true)} disabled={disabled}>
            <Pencil size={12} aria-hidden="true" /> My own words
          </button>
        )}
        {q.delegable !== false && (
          <button type="button" className={styles.bpLink} onClick={onDelegate} disabled={disabled} title="Not sure? The AI picks the recommended option — you can change it later.">
            <Wand2 size={12} aria-hidden="true" /> Let AI decide
          </button>
        )}
        {!q.required && !q.editing && (
          <button type="button" className={styles.bpLink} onClick={onSkip} disabled={disabled}>
            <SkipForward size={12} aria-hidden="true" /> Skip
          </button>
        )}
        <span className={styles.fuSource}>{q.source === 'agent' ? 'Blueprint AI' : 'Built-in question'}</span>
      </div>
    </div>
  );
}

function StageBar({ assessment, current }) {
  return (
    <ol className={styles.dcStages} aria-label="Discovery stages">
      {STAGES.map((st) => {
        const s = assessment.byStage[st.id];
        const state =
          st.id === 'review'
            ? current === 'review'
              ? 'current'
              : assessment.enough
                ? 'ready'
                : 'todo'
            : current === st.id
              ? 'current'
              : s && s.total && s.known === s.total
                ? 'done'
                : s && !s.requiredMissing.length && s.decided > 0
                  ? 'ready'
                  : 'todo';
        return (
          <li key={st.id} data-state={state} title={`${st.label}${s ? ` — ${s.known} of ${s.total} known${s.requiredMissing.length ? ` · needed: ${s.requiredMissing.map((t) => TOPIC_LABEL[t]).join(', ')}` : ''}` : ''}`}>
            <span aria-hidden="true">{state === 'done' ? <Check size={10} strokeWidth={3} /> : null}</span>
            {st.short || st.label}
          </li>
        );
      })}
    </ol>
  );
}

function Brief({ session, typeLabel, disabled }) {
  const { spec, features } = session;
  const find = (sid, label) => spec.sections.find((s) => s.id === sid)?.items.find((x) => x.label === label);
  const rows = [
    ['Business type', { value: typeLabel, source: 'default' }],
    ['Goal', find('overview', 'Business purpose')],
    ['Audience', find('audience', 'Primary users')],
    ['Design', find('design', 'Look and feel')],
    ['Features', { value: features.map((f) => f.label).join(', ') || '—', source: session.answers.some((a) => a.topic === 'features') ? 'you' : 'default', topic: 'features' }],
    ['Technical', find('deployment', 'Hosting')],
  ];
  return (
    <details className={styles.dcBrief} open>
      <summary>What I know so far</summary>
      <dl>
        {rows.map(([label, x]) => (
          <div key={label} data-missing={!x || x.source === 'missing' ? 'true' : undefined}>
            <dt>{label}</dt>
            <dd>
              <span>{x && x.source !== 'missing' ? x.value : 'Not yet'}</span>
              <Source source={x?.source} />
              {x?.topic && (
                <button type="button" className={styles.dcIconBtn} onClick={() => session.edit(x.topic)} disabled={disabled} aria-label={`Edit ${label}`}>
                  <Pencil size={11} aria-hidden="true" />
                </button>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function Review({ session, disabled, onClose }) {
  const { spec } = session;
  return (
    <div className={styles.dcReview} data-dc-new>
      <div className={styles.dcHead}>
        <ClipboardCheck size={15} aria-hidden="true" />
        <span>Review the requirements</span>
      </div>
      {spec.unresolved.length > 0 && (
        <p className={styles.dcNote} data-tone="warn">
          Still needed: {spec.unresolved.map((u) => u.label).join(', ')}. Answer them or let the AI decide.
        </p>
      )}
      {spec.assumptions.length > 0 && (
        <p className={styles.dcNote}>
          {spec.assumptions.length} line{spec.assumptions.length === 1 ? ' is an assumption' : 's are assumptions'} (read from your description or chosen by the AI) — confirm or change them.
        </p>
      )}
      {spec.sections.map((sec) => (
        <section key={sec.id} className={styles.dcSpecSection}>
          <h4>{sec.label}</h4>
          <ul>
            {sec.items
              .filter((x) => x.label !== 'Request')
              .map((x) => (
                <li key={`${sec.id}:${x.label}`} data-src={x.source}>
                  <span className={styles.dcSpecLabel}>{x.label}</span>
                  <span className={styles.dcSpecValue}>
                    {x.value}
                    {x.review && <span className={styles.dcSrc} data-src="review">re-check</span>}
                    <Source source={x.source} />
                  </span>
                  {x.topic && (
                    <span className={styles.dcSpecActions}>
                      {x.source === 'description' && (
                        <button type="button" className={styles.bpLink} onClick={() => session.confirmInferred(x.topic)} disabled={disabled}>
                          Confirm
                        </button>
                      )}
                      <button type="button" className={styles.dcIconBtn} onClick={() => { onClose(); session.edit(x.topic); }} disabled={disabled} aria-label={`Edit ${x.label}`}>
                        <Pencil size={11} aria-hidden="true" />
                      </button>
                    </span>
                  )}
                </li>
              ))}
          </ul>
        </section>
      ))}
      <section className={styles.dcSpecSection}>
        <h4>Acceptance criteria</h4>
        <ul>
          {spec.acceptance.map((a) => (
            <li key={a}>
              <span className={styles.dcSpecValue}>{a}</span>
            </li>
          ))}
        </ul>
      </section>
      <div className={styles.dcPlanActions}>
        <button type="button" className={styles.dcFinishBtn} onClick={session.approve} disabled={disabled || spec.unresolved.length > 0}>
          <Check size={15} aria-hidden="true" /> Approve &amp; create the plan
        </button>
        <button type="button" className={styles.bpLink} onClick={onClose} disabled={disabled}>
          <ArrowLeft size={12} aria-hidden="true" /> Back to the questions
        </button>
      </div>
      <p className={styles.bpHint}>Approving sends these requirements to the Blueprint Agent; Bolt reviews the blueprint before anything is built.</p>
    </div>
  );
}

export default function DiscoveryChat({ session, disabled, onViewPlan, spotlight = false, viewPlanLabel = 'View the full plan', variant = 'panel' }) {
  const { current, qStatus, answers, canFinish, plan, assessment, inferred, spec, approval, dropped } = session;
  const threadRef = useRef(null);
  const [reviewing, setReviewing] = useState(false);
  const busy = disabled || plan.status === 'analysing';
  const typeLabel = (PRODUCT_TYPES[session.data && !session.stale ? session.data.type : null] || null)?.label || spec.sections[0].items.find((x) => x.label === 'Category')?.value;

  // Newest message slides up; the thread follows it.
  useIsoLayoutEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    // in the floating workspace the page scrolls, not the thread
    if (variant === 'studio') el.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    const fresh = el.querySelectorAll('[data-dc-new]');
    if (!fresh.length || prefersReducedMotion()) return;
    gsap.fromTo(fresh, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.4, ease: EASE.outQuart });
  }, [current?.topic, current?.editing, qStatus, answers.length, reviewing, variant]);

  if (qStatus === 'idle' && plan.status === 'idle') return null;

  // ─── Final analysis ───
  if (plan.status === 'analysing') {
    return (
      <section className={styles.dcCard} data-variant={variant} aria-live="polite" data-bp-block>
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
      <section className={styles.dcCard} data-variant={variant} data-bp-block>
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
        {approval.status === 'approved' && <p className={styles.dcNote} data-tone="ok">Requirements approved — the plan follows them.</p>}
        {spec.assumptions.length > 0 && approval.status !== 'approved' && (
          <p className={styles.dcNote}>
            Built on {spec.assumptions.length} assumption{spec.assumptions.length === 1 ? '' : 's'} — see “Your answers”.
          </p>
        )}
        <div className={styles.dcPlanActions}>
          <button type="button" className={styles.dcContinue} onClick={onViewPlan}>
            <FileText size={14} aria-hidden="true" /> {viewPlanLabel}
          </button>
          {plan.status === 'stale' && (
            <button type="button" className={styles.bpLink} onClick={session.finish}>
              <RefreshCw size={12} aria-hidden="true" /> Update the plan
            </button>
          )}
        </div>
        <details className={styles.dcRecap}>
          <summary>Your answers ({answers.length + Object.keys(inferred).length})</summary>
          <ul className={styles.fuAnswers}>
            {answers.map((a) => (
              <li key={a.topic}>
                <span className={styles.fuAnswerText}>
                  <span className={styles.fuAnswerQ}>{TOPIC_LABEL[a.topic]}</span>
                  <span className={styles.fuAnswerA}>
                    {a.answer} <Source source={a.delegated ? 'ai' : 'you'} />
                  </span>
                </span>
                <button type="button" className={styles.toolChipX} onClick={() => session.edit(a.topic)} aria-label={`Change your answer about ${TOPIC_LABEL[a.topic]}`}>
                  <Pencil size={12} aria-hidden="true" />
                </button>
              </li>
            ))}
            {Object.values(inferred).map((x) => (
              <li key={x.topic}>
                <span className={styles.fuAnswerText}>
                  <span className={styles.fuAnswerQ}>{TOPIC_LABEL[x.topic]}</span>
                  <span className={styles.fuAnswerA}>
                    {x.answer} <Source source="description" />
                  </span>
                </span>
                <button type="button" className={styles.toolChipX} onClick={() => session.edit(x.topic)} aria-label={`Change ${TOPIC_LABEL[x.topic]}`}>
                  <Pencil size={12} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </details>
      </section>
    );
  }

  // ─── Discovery ───
  const stage = reviewing ? 'review' : current?.category || (qStatus === 'done' ? 'review' : null);
  const assumed = Object.values(inferred);
  const reviewFirst = spec.needsReview;
  return (
    <section
      id="blueprint-followup"
      className={styles.dcCard} data-variant={variant}
      data-spotlight={spotlight ? 'true' : undefined}
      aria-label="Blueprint discovery"
      data-bp-block
    >
      <div className={styles.dcHead}>
        <Sparkles size={15} aria-hidden="true" />
        <span>Discovery</span>
        <span className={styles.dcCoverage} title="How complete the requirements are">
          {assessment.score}% complete
        </span>
      </div>
      <StageBar assessment={assessment} current={stage} />
      <Brief session={session} typeLabel={typeLabel} disabled={busy} />

      {reviewing ? (
        <Review session={session} disabled={busy} onClose={() => setReviewing(false)} />
      ) : (
        <div ref={threadRef} className={styles.dcThread} aria-live="polite">
          {assumed.length > 0 && (
            <div className={styles.dcBubbleAi}>
              <span className={styles.dcTopic}>From your description</span>
              <p className={styles.dcWhy}>I won’t ask about these — your description already says it. They stay assumptions until you confirm them.</p>
              <ul className={styles.dcAssumed}>
                {assumed.map((x) => (
                  <li key={x.topic}>
                    <span>
                      <b>{TOPIC_LABEL[x.topic]}:</b> {x.answer} <small>(“{x.evidence}”)</small>
                    </span>
                    <span className={styles.dcSpecActions}>
                      <button type="button" className={styles.bpLink} onClick={() => session.confirmInferred(x.topic)} disabled={busy}>
                        Confirm
                      </button>
                      <button type="button" className={styles.bpLink} onClick={() => session.edit(x.topic)} disabled={busy}>
                        Change
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {answers.map((a) => (
            <div key={a.topic} className={styles.dcPair} data-editing={session.editing === a.topic ? 'true' : undefined}>
              <div className={styles.dcBubbleAi}>
                <span className={styles.dcTopic}>{TOPIC_LABEL[a.topic]}</span>
                <p className={styles.dcQ}>{a.question}</p>
              </div>
              <div className={styles.dcBubbleMe}>
                <span>
                  {a.answer}
                  {a.delegated && <span className={styles.dcSrc} data-src="ai">AI decided</span>}
                  {a.confirmed && <span className={styles.dcSrc} data-src="you">confirmed</span>}
                  {a.review && <span className={styles.dcSrc} data-src="review">re-check</span>}
                </span>
                <button type="button" className={styles.dcUndo} onClick={() => session.edit(a.topic)} aria-label={`Edit your answer about ${TOPIC_LABEL[a.topic]}`} disabled={busy}>
                  <Pencil size={11} aria-hidden="true" />
                </button>
                <button type="button" className={styles.dcUndo} onClick={() => session.removeAnswer(a.topic)} aria-label={`Remove your answer about ${TOPIC_LABEL[a.topic]}`} disabled={busy}>
                  <X size={12} aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}

          {dropped.length > 0 && (
            <div className={styles.dcNote} data-tone="warn" data-dc-new>
              {dropped.map((x) => (
                <span key={x.topic}>
                  Removed “{TOPIC_LABEL[x.topic]}: {x.answer}” — {x.reason.toLowerCase()}.
                </span>
              ))}
              <button type="button" className={styles.bpLink} onClick={session.dismissDropped}>
                OK
              </button>
            </div>
          )}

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
              key={`${current.topic}:${current.editing ? 'edit' : 'ask'}`}
              q={current}
              disabled={busy}
              canBack={answers.length > 0}
              onAnswer={(option, text, picked) => session.answer(current, option, text, picked)}
              onSkip={session.skip}
              onDelegate={session.delegate}
              onBack={session.back}
              onCancelEdit={session.cancelEdit}
            />
          )}

          {qStatus === 'done' && (
            <div className={styles.dcBubbleAi} data-dc-new>
              <p className={styles.dcQ}>
                {assessment.exhausted && !assessment.enough ? 'That’s as many questions as I’ll ask — the rest can use safe defaults.' : 'That’s everything I need.'}{' '}
                {reviewFirst ? 'Review the requirements, then create the plan.' : 'Create the plan when you’re ready.'}
              </p>
              {session.skipped.length > 0 && (
                <button type="button" className={styles.bpLink} onClick={session.askMore}>
                  <Pencil size={12} aria-hidden="true" /> Go back to the {session.skipped.length} skipped
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {!reviewing && (
        <div className={styles.dcFinish}>
          {reviewFirst ? (
            <button type="button" className={styles.dcFinishBtn} onClick={() => setReviewing(true)} disabled={!canFinish || busy}>
              <ClipboardCheck size={15} aria-hidden="true" />
              Review requirements
            </button>
          ) : (
            <button type="button" className={styles.dcFinishBtn} onClick={session.finish} disabled={!canFinish || busy}>
              <Sparkles size={15} aria-hidden="true" />
              Create the plan
            </button>
          )}
          <p className={styles.bpHint}>
            {canFinish
              ? reviewFirst
                ? `${spec.assumptions.length} assumption${spec.assumptions.length === 1 ? '' : 's'} to look at before the plan.`
                : qStatus === 'done'
                  ? 'All set.'
                  : 'Enough to plan — more answers make it sharper.'
              : `Still needed: ${assessment.requiredMissing.map((t) => TOPIC_LABEL[t]).join(', ')}.`}
            {canFinish && reviewFirst && (
              <>
                {' '}
                <button type="button" className={styles.bpLink} onClick={session.finish} disabled={busy}>
                  Skip review
                </button>
              </>
            )}
          </p>
        </div>
      )}
    </section>
  );
}
