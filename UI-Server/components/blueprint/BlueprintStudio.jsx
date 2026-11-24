'use client';

/**
 * BlueprintStudio — the floating Blueprint.io workspace that opens over
 * Build.io once a prompt is sent. One guided journey, in place:
 *
 *   1 Questions   the adaptive discovery (DiscoveryChat — same session as
 *                 the side panel), ending with the approved requirements
 *   2 Brand       light / dark, accent, type pairing → the palette
 *   3 Tech stack  what the plan will be built with, and why
 *   4 Design      six suggested designs, browse more templates, or scratch
 *   → Finalise    hands over to the full plan (PlanSheet), then Canvas.io
 *
 * Steps 2–4 change the ready plan's design in place (blueprint.updateDesign),
 * so nothing is regenerated. Closing keeps everything: reopen from the
 * "Continue in Blueprint" cue or the side panel.
 *
 * Props: open, onClose, blueprint (useBlueprintSession), typeInfo
 * ({ label, Icon }), onFinalise() — show the full plan.
 */

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, FileCheck2, Layers, MessagesSquare, Palette, X } from 'lucide-react';
import DiscoveryChat from '@/app/prompt-entry/_components/DiscoveryChat';
import { BrandControls, DesignDirection } from './DesignStudio';
import ps from './plan-sheet.module.css';
import styles from './blueprint-studio.module.css';

const STEPS = [
  { id: 'questions', label: 'Questions', Icon: MessagesSquare },
  { id: 'brand', label: 'Brand', Icon: Palette },
  { id: 'stack', label: 'Tech stack', Icon: Layers },
  { id: 'design', label: 'Design', Icon: FileCheck2 },
];

const STACK_GROUPS = [
  ['frontend', 'Frontend'],
  ['backend', 'Backend'],
  ['database', 'Database'],
  ['auth', 'Sign-in'],
  ['apis', 'API'],
  ['integrations', 'Integrations'],
];

export default function BlueprintStudio({ open, onClose, blueprint, typeInfo, onFinalise }) {
  const [step, setStep] = useState('questions');
  const bodyRef = useRef(null);
  const plan = blueprint.plan.status === 'ready' ? blueprint.plan.data : null;
  // Without a ready plan only the questions can be shown.
  const current = plan ? step : 'questions';
  const index = STEPS.findIndex((s) => s.id === current);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [current]);

  if (!open) return null;
  const TypeIcon = typeInfo?.Icon;
  const go = (id) => plan && setStep(id);
  const next = () => (index < STEPS.length - 1 ? go(STEPS[index + 1].id) : onFinalise());
  const back = () => index > 0 && go(STEPS[index - 1].id);

  return (
    <div className={ps.backdrop} onClick={onClose} role="presentation">
      <div className={`${ps.sheet} ${styles.studio}`} role="dialog" aria-modal="true" aria-labelledby="bs-title" onClick={(e) => e.stopPropagation()}>
        <header className={ps.head}>
          <div>
            <p className={ps.kicker}>
              Blueprint<span>.io</span> · Discovery
            </p>
            <h2 className={ps.title} id="bs-title">
              {plan?.name || 'Shape your product'}
            </h2>
            <p className={ps.meta}>
              {TypeIcon && <TypeIcon size={13} aria-hidden="true" className={styles.typeIcon} />}
              {typeInfo?.label || 'Product'} · {plan ? 'Requirements approved' : `${blueprint.coverage?.covered || 0} of ${blueprint.coverage?.total || 0} topics covered`}
            </p>
          </div>
          <div className={ps.headActions}>
            <button type="button" className={ps.close} onClick={onClose} aria-label="Close Blueprint.io (your answers are kept)">
              <X size={16} />
            </button>
          </div>
        </header>

        <nav className={styles.stepper} aria-label="Blueprint steps">
          {STEPS.map((s, i) => {
            const done = plan && i < index;
            const on = s.id === current;
            const reachable = plan || s.id === 'questions';
            return (
              <button key={s.id} type="button" className={styles.step} data-on={on || undefined} data-done={done || undefined} disabled={!reachable} aria-current={on ? 'step' : undefined} aria-label={`Step ${i + 1}: ${s.label}${done ? ' (done)' : ''}`} onClick={() => go(s.id)}>
                <span className={styles.stepDot} aria-hidden="true">
                  {done ? <Check size={12} strokeWidth={3} /> : i + 1}
                </span>
                <s.Icon size={14} aria-hidden="true" className={styles.stepIcon} />
                <span className={styles.stepLabel}>{s.label}</span>
              </button>
            );
          })}
        </nav>

        <div ref={bodyRef} className={styles.body}>
          {current === 'questions' && (
            <div className={styles.questions}>
              <DiscoveryChat session={blueprint} onViewPlan={() => setStep('brand')} viewPlanLabel="Continue to brand" variant="studio" />
            </div>
          )}

          {current === 'brand' && plan && (
            <section className={styles.pane} aria-labelledby="bs-brand">
              <h3 className={styles.h} id="bs-brand">
                Brand & palette
              </h3>
              <p className={styles.lead}>Pick the feel. The palette, Canvas.io screens and the generated code all follow it.</p>
              <BrandControls plan={plan} onChange={blueprint.updateDesign} heading={false} />
            </section>
          )}

          {current === 'stack' && plan && (
            <section className={styles.pane} aria-labelledby="bs-stack">
              <h3 className={styles.h} id="bs-stack">
                Recommended tech stack
              </h3>
              <p className={styles.lead}>Chosen from your answers — {plan.requirements.coreFeatures.length} features, {plan.dev.endpoints.length} API routes. Libraries can be changed later in Code.</p>
              <div className={styles.stack}>
                {STACK_GROUPS.map(([key, label]) =>
                  plan.tech[key]?.length ? (
                    <div key={key} className={styles.stackGroup}>
                      <span className={styles.stackLabel}>{label}</span>
                      <ul>
                        {plan.tech[key].map((t) => (
                          <li key={`${key}-${t.name}`}>
                            <b>{t.name}</b>
                            <span>{t.detail}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null
                )}
              </div>
            </section>
          )}

          {current === 'design' && plan && (
            <section className={styles.pane} aria-labelledby="bs-design">
              <h3 className={styles.h} id="bs-design">
                Choose a design
              </h3>
              <DesignDirection plan={plan} onChange={blueprint.updateDesign} heading={false} />
            </section>
          )}
        </div>

        <footer className={styles.foot}>
          <span className={styles.footNote}>
            {plan
              ? current === 'design'
                ? plan.design.template
                  ? `Design: ${plan.design.template.name}`
                  : 'Design: from scratch'
                : `Step ${index + 1} of ${STEPS.length}`
              : 'Answer the questions, then approve the requirements.'}
          </span>
          <div className={styles.footActions}>
            {plan && index > 0 && (
              <button type="button" className={styles.ghost} onClick={back}>
                <ArrowLeft size={14} aria-hidden="true" /> Back
              </button>
            )}
            {plan && (
              <button type="button" className={ps.primary} onClick={next}>
                {current === 'design' ? 'Finalise blueprint' : 'Next'} <ArrowRight size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
