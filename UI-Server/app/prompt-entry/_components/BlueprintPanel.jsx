'use client';

/**
 * Blueprint.io panel (right side)
 * ----------------------------------------
 * Reads the description and explains what will be built, in plain words:
 *  1. Product type — what kind of product this is (marketplace, store, …).
 *  2. Discovery — the Blueprint AI asks about the business, users,
 *     features, flows, data, design, integrations and more, one question
 *     at a time; then its final analysis produces the project plan.
 *  3. Overview — a short summary.
 *  4. Features — recommended for this type, adjusted by the answers.
 *  5. Tech stack — what those features need, with logos (SVG).
 *  6. Full blueprint — pages, data, API routes and database tables.
 *  7. Canvas.io — opens the canvas with the plan; locked until the plan
 *     is ready.
 *
 * The Blueprint AI starts by itself once the description is written; until
 * it answers, a quick in-browser preview fills 1, 3–5.
 */

import { useMemo, useRef } from 'react';
import gsap from 'gsap';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  Database,
  FileText,
  Lock,
  PanelRightClose,
  PanelRightOpen,
  Plug,
  RefreshCw,
  Sparkles,
  Table2,
} from 'lucide-react';
import styles from '../prompt-entry.module.css';
import { WRITING_TIPS } from './data';
import { PRODUCT_TYPES, aiOverview, featuresFor, guessProductType, quickOverview, stackFor } from './blueprint';
import { EASE, prefersReducedMotion, useIsoLayoutEffect } from './motion';

const LIST_MAX = 8;

function Wordmark({ name }) {
  return (
    <span className={styles.bpWordmark}>
      {name}
      <span className={styles.wordmarkIo}>.io</span>
    </span>
  );
}

function DetailList({ icon: Icon, title, count, children }) {
  return (
    <details className={styles.bpDetails}>
      <summary>
        <ChevronRight size={14} aria-hidden="true" className={styles.bpChevron} />
        <Icon size={15} aria-hidden="true" />
        <span className={styles.bpDetailsTitle}>{title}</span>
        <span className={styles.count}>{count}</span>
      </summary>
      <ul className={styles.bpList}>{children}</ul>
    </details>
  );
}

function More({ total }) {
  if (total <= LIST_MAX) return null;
  return <li className={styles.bpMore}>and {total - LIST_MAX} more</li>;
}

export default function BlueprintPanel({
  collapsed,
  onToggleCollapse,
  mode,
  template,
  sections,
  prompt,
  hasPrompt,
  loading,
  blueprint,
  onOpenCanvas,
  onViewPlan,
  onOpenStudio,
}) {
  const bodyRef = useRef(null);
  const stackRef = useRef(null);
  const seenTech = useRef(new Set());

  // The last AI blueprint stays on screen while a newer one is being made.
  const ai = blueprint.data && !blueprint.stale ? blueprint.data : null;
  const type = ai ? ai.type : guessProductType(prompt, mode.id, template);
  const typeInfo = PRODUCT_TYPES[type] || PRODUCT_TYPES.OTHER;
  const TypeIcon = typeInfo.Icon;
  const features = useMemo(() => featuresFor(type, blueprint.answers), [type, blueprint.answers]);
  const stack = useMemo(() => stackFor(mode.id, features), [mode.id, features]);
  const overview = ai ? aiOverview(ai, features) : quickOverview(type, sections, features, mode.id);
  const featuresRef = useRef(null);
  const seenFeatures = useRef(new Set());
  const phase = !hasPrompt ? 'empty' : ai ? 'ai' : 'quick';

  // New stack tiles pop in; tiles already shown stay put.
  useIsoLayoutEffect(() => {
    const el = stackRef.current;
    if (!el) {
      seenTech.current = new Set();
      return;
    }
    const fresh = [...el.querySelectorAll('[data-tech]')].filter((t) => !seenTech.current.has(t.dataset.tech));
    seenTech.current = new Set(stack.map((s) => s.id));
    if (!fresh.length || prefersReducedMotion()) return;
    gsap.fromTo(
      fresh,
      { opacity: 0, y: 6, scale: 0.94 },
      { opacity: 1, y: 0, scale: 1, duration: 0.35, stagger: 0.04, ease: EASE.outQuart }
    );
  }, [stack, phase]);

  // Features an answer just added pop in with a glow.
  useIsoLayoutEffect(() => {
    const el = featuresRef.current;
    if (!el) {
      seenFeatures.current = new Set();
      return;
    }
    const fresh = [...el.querySelectorAll('[data-feature]')].filter((f) => !seenFeatures.current.has(f.dataset.feature));
    const first = seenFeatures.current.size === 0;
    seenFeatures.current = new Set(features.map((f) => f.id));
    if (!fresh.length || first || prefersReducedMotion()) return;
    gsap.fromTo(
      fresh,
      { opacity: 0, scale: 0.85, boxShadow: '0 0 0 0 rgba(var(--accent-rgb), 0.6)' },
      { opacity: 1, scale: 1, boxShadow: '0 0 0 6px rgba(var(--accent-rgb), 0)', duration: 0.6, stagger: 0.06, ease: EASE.outExpo }
    );
  }, [features, phase]);

  // Blocks fade up when the panel switches between empty, preview, AI
  // result and progress.
  useIsoLayoutEffect(() => {
    if (!bodyRef.current || prefersReducedMotion()) return;
    gsap.fromTo(
      bodyRef.current.querySelectorAll('[data-bp-block]'),
      { opacity: 0, y: 8 },
      { opacity: 1, y: 0, duration: 0.4, stagger: 0.05, ease: EASE.outQuart }
    );
  }, [phase]);

  let status;
  if (blueprint.plan.status === 'analysing') status = { state: 'busy', text: 'Analysing your project…' };
  else if (blueprint.plan.status === 'ready') status = { state: 'live', text: 'Plan ready' };
  else if (blueprint.qStatus === 'ready' || blueprint.qStatus === 'loading') status = { state: 'live', text: 'Discovery in progress' };
  else if (loading) status = { state: 'busy', text: 'Reading your request' };
  else if (blueprint.updating && !blueprint.stale) status = { state: 'busy', text: 'Updating the blueprint…' };
  else if (blueprint.status === 'loading') status = { state: 'busy', text: 'Analysing…' };
  else if (ai) status = { state: 'live', text: 'Blueprint AI' };
  else if (blueprint.stale) status = { state: 'idle', text: 'Description changed' };
  else if (hasPrompt) status = { state: 'live', text: 'Quick preview' };
  else status = { state: 'idle', text: 'Waiting for your description' };

  if (collapsed) {
    return (
      <div className={`${styles.rail} ${styles.railRight}`}>
        <button
          type="button"
          className={styles.railBtn}
          onClick={onToggleCollapse}
          aria-label="Show Blueprint.io"
          aria-expanded="false"
          aria-controls="plan-panel"
          data-cursor="Blueprint.io"
        >
          <PanelRightOpen size={18} aria-hidden="true" />
          <span className={styles.railText} aria-hidden="true">Blueprint.io</span>
        </button>
        <span className={styles.railDivider} aria-hidden="true" />
        {hasPrompt && (
          <span className={styles.railType} title={typeInfo.label}>
            <TypeIcon size={18} aria-hidden="true" />
            <span className={styles.srOnly}>{typeInfo.label}</span>
          </span>
        )}
        <span className={styles.railStatus} data-state={status.state} title={status.text}>
          {status.state === 'busy' ? <span className={styles.miniSpinner} aria-hidden="true" /> : <i aria-hidden="true" />}
          <span className={styles.srOnly}>{status.text}</span>
        </span>
      </div>
    );
  }

  return (
    <div id="plan-panel" className={styles.planPanel}>
      <div className={styles.planHead}>
        <h2 className={styles.bpTitle} id="plan-title">
          <Wordmark name="Blueprint" />
        </h2>
        <button
          type="button"
          className={styles.iconBtn}
          onClick={onToggleCollapse}
          aria-label="Hide Blueprint.io"
          aria-expanded="true"
          aria-controls="plan-panel"
        >
          <PanelRightClose size={18} aria-hidden="true" />
        </button>
      </div>
      <span className={styles.planStatus} data-state={status.state} aria-live="polite">
        <i aria-hidden="true" />
        {status.text}
      </span>

      <div ref={bodyRef} className={styles.bpBody}>
        {phase === 'empty' && (
          <>
            <p className={styles.planEmpty} data-bp-block>
              Describe your idea and Blueprint.io will work out what kind of product it is, the
              technology it needs, and a plan of its pages and data.
            </p>
            <section className={styles.planBlock} aria-labelledby="plan-tips" data-bp-block>
              <h3 className={styles.planBlockTitle} id="plan-tips">Tips for a better result</h3>
              <ul className={styles.tips}>
                {WRITING_TIPS.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </section>
          </>
        )}

        {(phase === 'quick' || phase === 'ai') && (
          <>
            {/* 1. Product type */}
            <section className={styles.bpType} aria-label="Product type" data-bp-block>
              <span className={styles.bpTypeIcon} aria-hidden="true">
                <TypeIcon size={20} />
              </span>
              <span className={styles.bpTypeText}>
                <span className={styles.bpTypeLabel}>
                  {typeInfo.label}
                  {ai?.confidence != null && (
                    <span className={styles.bpBadge}>{Math.round(ai.confidence * 100)}% match</span>
                  )}
                  {!ai && <span className={`${styles.bpBadge} ${styles.bpBadgeDim}`}>Quick guess</span>}
                </span>
                <span className={styles.bpTypeBlurb}>{typeInfo.blurb}</span>
              </span>
            </section>

            {/* 2. Discovery happens in the floating Blueprint.io workspace;
                the side panel only shows where it stands and reopens it. */}
            {blueprint.qStatus !== 'idle' || blueprint.plan.status !== 'idle' ? (
              <section className={styles.bpLauncher} data-bp-block aria-label="Blueprint.io discovery">
                <div className={styles.bpLauncherHead}>
                  <span>{blueprint.plan.status === 'ready' ? 'Plan ready' : blueprint.plan.status === 'analysing' ? 'Creating the plan…' : 'Discovery in progress'}</span>
                  {blueprint.plan.status !== 'ready' && <b>{blueprint.assessment?.score ?? 0}%</b>}
                </div>
                {blueprint.plan.status !== 'ready' && (
                  <span className={styles.bpLauncherMeter} aria-hidden="true">
                    <span style={{ transform: `scaleX(${Math.min(1, (blueprint.assessment?.score ?? 0) / 100)})` }} />
                  </span>
                )}
                <button type="button" className={styles.bpLauncherBtn} onClick={blueprint.plan.status === 'ready' ? onViewPlan : onOpenStudio} disabled={loading}>
                  {blueprint.plan.status === 'ready' ? 'View the full plan' : 'Continue in Blueprint.io'} <ArrowRight size={14} aria-hidden="true" />
                </button>
              </section>
            ) : null}

            {/* 3. Overview */}
            <section className={styles.planBlock} aria-labelledby="bp-overview" data-bp-block>
              <h3 className={styles.planBlockTitle} id="bp-overview">Overview</h3>
              <p className={styles.bpOverview}>{overview}</p>
            </section>

            {/* 4. Features */}
            <section className={styles.planBlock} aria-labelledby="bp-features" data-bp-block>
              <div className={styles.planBlockHead}>
                <h3 className={styles.planBlockTitle} id="bp-features">Features</h3>
                <span className={styles.count}>{features.length}</span>
              </div>
              <ul ref={featuresRef} className={styles.bpFeatures}>
                {features.map(({ id, label, Icon, source }) => (
                  <li
                    key={id}
                    className={styles.bpFeature}
                    data-feature={id}
                    data-source={source}
                    title={source === 'answer' ? 'Added from your answers' : 'Recommended for this kind of product'}
                  >
                    <Icon size={13} aria-hidden="true" />
                    {label}
                  </li>
                ))}
              </ul>
            </section>

            {/* 5. Tech stack */}
            <section className={styles.planBlock} aria-labelledby="bp-stack" data-bp-block>
              <div className={styles.planBlockHead}>
                <h3 className={styles.planBlockTitle} id="bp-stack">Tech stack</h3>
                <span className={styles.count}>{stack.length} tools</span>
              </div>
              <ul ref={stackRef} className={styles.bpStack}>
                {stack.map(({ id, name, role, about, Icon, color }) => (
                  <li key={id} className={styles.bpTech} data-tech={id} title={`${name} — ${about}`}>
                    <span className={styles.bpTechLogo} style={{ color }} aria-hidden="true">
                      <Icon size={18} />
                    </span>
                    <span className={styles.bpTechText}>
                      <span className={styles.bpTechName}>{name}</span>
                      <span className={styles.bpTechRole}>{role}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            {/* Quick preview only: parts of the page found in the description */}
            {!ai && mode.id !== 'backend' && sections.length > 0 && (
              <section className={styles.planBlock} aria-labelledby="plan-sections" data-bp-block>
                <h3 className={styles.planBlockTitle} id="plan-sections">Parts of the page</h3>
                <ul className={styles.sections}>
                  {sections.map((s) => (
                    <li key={s} className={styles.section}>
                      <Check size={14} aria-hidden="true" />
                      {s}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Discovery not started yet */}
            {blueprint.qStatus === 'idle' && blueprint.plan.status === 'idle' && (
              <section className={styles.bpAnalyse} data-bp-block>
                {blueprint.status === 'loading' ? (
                  <div className={styles.bpAnalysing} role="status">
                    <span className={styles.miniSpinner} aria-hidden="true" />
                    <span>
                      Reading your idea…
                      <small>Blueprint.io will ask a few questions before it plans anything.</small>
                    </span>
                  </div>
                ) : (
                  <>
                    <button type="button" className={styles.bpAnalyseBtn} onClick={blueprint.start}>
                      <Sparkles size={16} aria-hidden="true" />
                      Start Blueprint discovery
                    </button>
                    <p className={styles.bpHint}>Blueprint.io asks about your goals, users, data and design, then writes the full plan.</p>
                  </>
                )}
              </section>
            )}
            {blueprint.status === 'error' && blueprint.qStatus !== 'idle' && (
              <p className={styles.bpHint} data-bp-block>
                Blueprint AI is offline, so the built-in questions are used. The plan still covers everything.
              </p>
            )}

            {ai && (
              <section className={styles.planBlock} aria-labelledby="bp-full" data-bp-block>
                <div className={styles.planBlockHead}>
                  <h3 className={styles.planBlockTitle} id="bp-full">
                    Full blueprint
                    {blueprint.updating && <span className={styles.miniSpinner} aria-label="Updating" />}
                  </h3>
                  <button type="button" className={styles.bpLink} onClick={blueprint.analyse}>
                    <RefreshCw size={12} aria-hidden="true" /> Re-analyse
                  </button>
                </div>
                <div className={styles.bpDetailsGroup}>
                  <DetailList icon={FileText} title="Pages" count={ai.pages.length}>
                    {ai.pages.slice(0, LIST_MAX).map((p) => (
                      <li key={`${p.name}${p.path}`}>
                        <span className={styles.bpItemMain}>{p.name}</span>
                        <code className={styles.bpCode}>{p.path}</code>
                        {p.auth && <Lock size={12} aria-label="Sign-in required" className={styles.bpLock} />}
                      </li>
                    ))}
                    <More total={ai.pages.length} />
                  </DetailList>
                  <DetailList icon={Database} title="Data" count={ai.entities.length}>
                    {ai.entities.slice(0, LIST_MAX).map((e) => (
                      <li key={e.name}>
                        <span className={styles.bpItemMain}>{e.name}</span>
                        <span className={styles.bpItemSub}>
                          {e.fields.slice(0, 4).join(', ')}
                          {e.fields.length > 4 ? '…' : ''}
                        </span>
                      </li>
                    ))}
                    <More total={ai.entities.length} />
                  </DetailList>
                  <DetailList icon={Plug} title="API routes" count={ai.endpoints.length}>
                    {ai.endpoints.slice(0, LIST_MAX).map((ep) => (
                      <li key={`${ep.method}${ep.path}`} title={ep.description}>
                        <span className={styles.bpMethod} data-method={ep.method}>
                          {ep.method}
                        </span>
                        <code className={styles.bpCode}>{ep.path}</code>
                      </li>
                    ))}
                    <More total={ai.endpoints.length} />
                  </DetailList>
                  <DetailList icon={Table2} title="Database tables" count={ai.tables.length}>
                    {ai.tables.slice(0, LIST_MAX).map((t) => (
                      <li key={t.name}>
                        <code className={styles.bpCode}>{t.name}</code>
                        <span className={styles.bpItemSub}>{t.columns.length} columns</span>
                      </li>
                    ))}
                    <More total={ai.tables.length} />
                  </DetailList>
                </div>
              </section>
            )}

            {/* 7. Canvas.io — only once the plan is ready */}
            <section className={styles.bpCanvas} data-bp-block>
              <button
                type="button"
                className={styles.bpCanvasBtn}
                onClick={onOpenCanvas}
                disabled={blueprint.plan.status !== 'ready'}
                data-cursor={blueprint.plan.status === 'ready' ? 'Open canvas' : undefined}
              >
                <span>
                  Open <Wordmark name="Canvas" />
                </span>
                {blueprint.plan.status === 'ready' ? <ArrowUpRight size={18} aria-hidden="true" /> : <Lock size={16} aria-hidden="true" />}
              </button>
              <p className={styles.bpHint}>
                {blueprint.plan.status === 'ready'
                  ? `Opens the canvas with the ${blueprint.plan.data.name} plan${template ? ` · ${template.name} template` : ''}.`
                  : blueprint.plan.status === 'stale'
                    ? 'Your answers changed — update the plan to open the canvas.'
                    : 'Unlocks once Blueprint.io has finished the plan.'}
              </p>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
