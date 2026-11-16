'use client';

/**
 * Prompt entry — "Build console"
 * ----------------------------------------
 * Where people describe what they want and start a generation. Three
 * columns: templates on the left, the description in the middle, and a
 * live "What we'll build" plan on the right (stacked on smaller screens).
 *
 * Written for non-technical users: plain labels, numbered steps, feedback
 * on how detailed the description is, and friendly errors. The values sent
 * to the API (mode, template id, backend niche) are unchanged.
 *
 * Design: design-kit/08-THEME-DARK-DEVTOOL.md (monochrome) + 06-PRODUCT-UI.
 * Motion (GSAP): intro timeline with masked headline lines, sliding mode
 * highlight, template text typing itself in, detail meter, section chips
 * popping into the plan, magnetic Create button, target-lock cursor, and a
 * "User request" read-back in the box, and a curtain wipe into Canvas.io. All of it is skipped under
 * prefers-reduced-motion.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from '@/lib/navigate';
import gsap from 'gsap';
import { AlertCircle, ArrowRight, ArrowUp, Globe, Layers, LayoutTemplate, Lightbulb, Server, X } from 'lucide-react';
import { takeNavState } from '@/lib/navState';
import { loadProject, saveProject, startProject } from '@/lib/project';
import PlanSheet from '@/components/blueprint/PlanSheet';
import BlueprintStudio from '@/components/blueprint/BlueprintStudio';
import styles from './prompt-entry.module.css';
import ConsoleHeader from './_components/ConsoleHeader';
import EstimateChip from '@/components/credits/EstimateChip';
import ConsoleFooter from './_components/ConsoleFooter';
import BlueprintPanel from './_components/BlueprintPanel';
import { PRODUCT_TYPES, featuresFor, guessProductType, useBlueprintSession } from './_components/blueprint';
import Sidebar from './_components/Sidebar';
import BackendPicker from './_components/BackendPicker';
import { addToHistory, clearHistory, loadHistory, removeFromHistory } from './_components/history';
import TargetCursor from './_components/TargetCursor';
import RequestHandoff, { requestChips } from './_components/RequestHandoff';
import HeroWordmark from './_components/HeroWordmark';
import ShellGlyphs from './_components/ShellGlyphs';
import BoltGuide from './_components/BoltGuide';
import RotatingLede from './_components/RotatingLede';
import { IDEAS, LEDES, MODES, NICHES, detectSections } from './_components/data';
import { feedTemplates, trackTemplateUse, useTemplateFeed } from './_components/templateFeed';
import {
  EASE,
  prefersReducedMotion,
  trackGlass,
  useIsoLayoutEffect,
  useMagnetic,
} from './_components/motion';

const RAIL_WIDTH = 64;

const MODE_ICONS = { frontend: Globe, backend: Server, fullstack: Layers };

// The example in the empty box follows the selected mode.
const PLACEHOLDERS = {
  frontend: 'e.g. A website for my bakery with a menu, photos of our cakes and a form to order a custom cake…',
  backend: 'e.g. A backend for a small online shop: products, customer orders and a shopping cart…',
  fullstack: 'e.g. A booking app for my yoga studio: a class schedule people can sign up for, with accounts…',
};

// Display preferences from the Settings menu, saved in this browser.
const PREFS_KEY = 'aakaario:prompt-prefs';
const DEFAULT_PREFS = { cursor: true, glyphs: true };

// A side column that can collapse to a slim rail. The grid reads the width
// from a CSS variable on the shell, which GSAP tweens; the choice is
// remembered in this browser.
function useCollapsiblePanel(shellRef, { storageKey, cssVar, expanded, selector }) {
  const [collapsed, setCollapsed] = useState(false);
  const ready = useRef(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(storageKey) === '1') setCollapsed(true);
    } catch {
      /* storage blocked — start expanded */
    }
  }, [storageKey]);

  useIsoLayoutEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    const width = `${collapsed ? RAIL_WIDTH : expanded}px`;
    if (!ready.current || prefersReducedMotion()) {
      gsap.set(shell, { [cssVar]: width });
    } else {
      gsap.to(shell, { [cssVar]: width, duration: 0.45, ease: EASE.inOutQuart });
      const panel = shell.querySelector(selector);
      if (panel?.firstElementChild) {
        gsap.fromTo(panel.firstElementChild, { opacity: 0 }, { opacity: 1, duration: 0.3, delay: 0.15, ease: EASE.outQuart });
      }
    }
    ready.current = true;
  }, [collapsed]);

  const toggle = useCallback(() => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(storageKey, c ? '0' : '1');
      } catch {
        /* storage blocked — the toggle still works for this visit */
      }
      return !c;
    });
  }, [storageKey]);

  return [collapsed, toggle];
}

const DETAIL_LEVELS = [
  'Add a little more detail',
  'Good start',
  'Looking good',
  'Great — plenty to work with',
];

function detailLevel(text, sectionCount) {
  const len = text.trim().length;
  if (len < 25) return 0;
  if (len < 70 || sectionCount < 2) return 1;
  if (len < 150 || sectionCount < 4) return 2;
  return 3;
}

export default function PromptEntry() {
  const router = useRouter();

  const [prompt, setPrompt] = useState('');
  // The chosen template (from the personal feed), or null for "from scratch".
  const [template, setTemplate] = useState(null);
  const selectedTemplate = template?.id || null;
  const [mode, setMode] = useState('frontend'); // 'frontend' | 'backend' | 'fullstack'
  const [backendNiche, setBackendNiche] = useState('REST CRUD API');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [shortcut, setShortcut] = useState('Ctrl');
  const [history, setHistory] = useState([]);
  const [prefs, setPrefs] = useState(DEFAULT_PREFS);
  const [sideTab, setSideTab] = useState('templates');
  const [handoffChips, setHandoffChips] = useState(null);
  const [nextCue, setNextCue] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  // The floating Blueprint.io workspace (questions → brand → stack → design).
  const [studioOpen, setStudioOpen] = useState(false);
  const studioOpenRef = useRef(false);
  useEffect(() => {
    studioOpenRef.current = studioOpen;
  }, [studioOpen]);

  const rootRef = useRef(null);
  const shellRef = useRef(null);
  const textareaRef = useRef(null);
  const alertRef = useRef(null);
  const meterRef = useRef(null);
  const ctaRef = useRef(null);
  const curtainRef = useRef(null);
  const curtainTextRef = useRef(null);
  const typeTween = useRef(null);

  const currentMode = MODES.find((m) => m.id === mode);
  const templateFeed = useTemplateFeed(history);
  const needsNiche = mode !== 'frontend';
  const sections = useMemo(() => detectSections(prompt), [prompt]);
  const level = detailLevel(prompt, sections.length);
  const hasPrompt = prompt.trim().length > 0;
  const blueprint = useBlueprintSession(prompt, mode, template);

  // Prefill from the landing-page hero's "Start with AI" handoff, if any.
  // Read-once: takeNavState clears it so a refresh doesn't keep re-filling
  // over whatever the user has since typed here.
  useEffect(() => {
    const stashed = takeNavState('heroPrompt');
    if (stashed && stashed.prompt) {
      // A plain website stays a website; anything with data or accounts
      // starts as a complete app.
      const guessed = guessProductType(stashed.prompt, 'fullstack') === 'CONTENT_SITE' ? 'frontend' : 'fullstack';
      setPrompt(stashed.prompt);
      setMode(guessed);
      startProject(stashed.prompt, { mode: guessed });
    } else {
      // Coming back from Canvas.io or Code: pick the project up again.
      const project = loadProject();
      if (project?.prompt) {
        setPrompt(project.prompt);
        if (project.mode) setMode(project.mode);
        blueprint.restore(project);
      }
    }
    if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) setShortcut('⌘');
    const past = loadHistory();
    setHistory(past);
    try {
      const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
      if (saved && typeof saved === 'object') setPrefs({ ...DEFAULT_PREFS, ...saved });
    } catch {
      /* storage blocked or bad JSON — keep defaults */
    }
  }, []);

  const updatePrefs = useCallback((next) => {
    setPrefs(next);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {
      /* storage blocked — the change still applies for this visit */
    }
  }, []);

  // ─── Collapsible side columns ──────────────────────────────────────
  const [sideCollapsed, toggleSide] = useCollapsiblePanel(shellRef, {
    storageKey: 'aakaario:prompt-side-collapsed',
    cssVar: '--side-w',
    expanded: 280,
    selector: '[data-anim="side"]',
  });
  const [planCollapsed, togglePlan] = useCollapsiblePanel(shellRef, {
    storageKey: 'aakaario:prompt-plan-collapsed',
    cssVar: '--plan-w',
    expanded: 360,
    selector: '[data-anim="plan"]',
  });

  useEffect(
    () => () => {
      typeTween.current?.kill();
    },
    []
  );

  // ─── Intro timeline ────────────────────────────────────────────────
  useIsoLayoutEffect(() => {
    if (prefersReducedMotion()) return undefined;
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: EASE.outExpo } });
      tl.from('[data-anim="eyebrow"]', { y: 12, opacity: 0, duration: 0.5 }, 0.1)
        .from('[data-anim="letter"]', { yPercent: 110, duration: 0.8, stagger: 0.045 }, 0.15)
        .from('[data-anim="fade"]', { y: 16, opacity: 0, duration: 0.6, stagger: 0.06 }, 0.35)
        .from('[data-anim="side"]', { x: -12, opacity: 0, duration: 0.5, stagger: 0.03 }, 0.2)
        .from('[data-anim="plan"]', { x: 12, opacity: 0, duration: 0.6 }, 0.4);
    }, rootRef);
    return () => ctx.revert();
  }, []);

  // Arrow keys move between the mode tabs (a radio group).
  const handleRadioKeys = (e, items, current, select) => {
    const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (!(e.key in keys)) return;
    e.preventDefault();
    const i = items.findIndex((x) => x.id === current);
    const next = (i + keys[e.key] + items.length) % items.length;
    select(items[next].id);
    e.currentTarget.querySelectorAll('[role="radio"]')[next]?.focus();
  };

  // ─── Detail meter ──────────────────────────────────────────────────
  useEffect(() => {
    if (!meterRef.current) return;
    const fill = hasPrompt ? Math.max(0.08, (level + 1) / DETAIL_LEVELS.length) : 0;
    gsap.to(meterRef.current, { scaleX: fill, duration: prefersReducedMotion() ? 0 : 0.5, ease: EASE.outQuart });
  }, [level, hasPrompt]);

  // ─── Error message slides open ─────────────────────────────────────
  useIsoLayoutEffect(() => {
    if (!error || !alertRef.current || prefersReducedMotion()) return;
    gsap.fromTo(alertRef.current, { height: 0, opacity: 0 }, { height: 'auto', opacity: 1, duration: 0.3, ease: EASE.outQuart });
  }, [error]);

  useMagnetic(ctaRef, 0.2);

  // ─── Filling the description ───────────────────────────────────────
  // Templates and ideas "type" themselves in, so it's clear where the text
  // went and that it can be edited.
  const typeIn = useCallback((text) => {
    typeTween.current?.kill();
    if (prefersReducedMotion()) {
      setPrompt(text);
      return;
    }
    const o = { n: 0 };
    typeTween.current = gsap.to(o, {
      n: text.length,
      duration: Math.min(1.1, Math.max(0.4, text.length / 200)),
      ease: 'power1.inOut',
      onUpdate: () => setPrompt(text.slice(0, Math.round(o.n))),
      onComplete: () => setPrompt(text),
    });
  }, []);

  // On small screens the sidebar sits below the form, so bring the text box
  // back into view after picking something from it.
  const showTextbox = () => {
    const ta = textareaRef.current;
    if (!ta || window.matchMedia('(min-width: 1024px)').matches) return;
    ta.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  };

  const reuseHistory = (h) => {
    setMode(MODES.some((m) => m.id === h.mode) ? h.mode : 'frontend');
    if (h.niche && NICHES.some((n) => n.id === h.niche)) setBackendNiche(h.niche);
    setTemplate((h.template && feedTemplates(templateFeed).find((t) => t.id === h.template)) || null);
    setError('');
    typeIn(h.prompt);
    showTextbox();
  };

  const handleTemplateSelect = (t) => {
    setTemplate(t);
    // A catalog template knows what it is: a dashboard is a full app, a site is a website.
    if (t.mode && MODES.some((m) => m.id === t.mode)) setMode(t.mode);
    setError('');
    typeIn(t.prompt);
    showTextbox();
  };

  const startFromScratch = () => {
    typeTween.current?.kill();
    if (template && prompt === template.prompt) setPrompt('');
    setTemplate(null);
    textareaRef.current?.focus();
  };

  const pickIdea = (text) => {
    setTemplate(null);
    setError('');
    typeIn(text);
  };

  const clearPrompt = () => {
    typeTween.current?.kill();
    setPrompt('');
    setTemplate(null);
    setError('');
    textareaRef.current?.focus();
  };

  // ─── Hand-off to Canvas.io ─────────────────────────────────────────
  // Everything Blueprint.io decided travels on in the project context
  // (lib/project.js): the prompt, the answers, the features and the plan.
  const playExit = () =>
    new Promise((resolve) => {
      if (prefersReducedMotion() || !curtainRef.current) {
        resolve();
        return;
      }
      // A hidden tab pauses animation frames; never let that hold up the
      // hand-off.
      const fallback = setTimeout(resolve, 1200);
      gsap
        .timeline({
          onComplete: () => {
            clearTimeout(fallback);
            resolve();
          },
        })
        .to(curtainRef.current, { scaleY: 1, duration: 0.6, ease: EASE.inOutQuart })
        .to(curtainTextRef.current, { opacity: 1, duration: 0.3 }, '-=0.15');
    });

  const openCanvas = async () => {
    const plan = blueprint.plan.status === 'ready' ? blueprint.plan.data : null;
    if (!plan) return;
    // The plan settles the mode: a "Website" that needs sign-in or payments
    // was planned as a complete app.
    const effectiveMode = plan.mode || mode;
    // A changed design (direction, theme, accent) counts as a new plan for Canvas.io.
    const prev = loadProject()?.plan;
    const samePlan = prev?.createdAt === plan.createdAt && (prev?.editedAt || 0) === (plan.editedAt || 0);
    saveProject({
      prompt,
      fullPrompt: blueprint.fullPrompt,
      mode: effectiveMode,
      template: selectedTemplate,
      niche: needsNiche ? backendNiche : null,
      productType: plan.type,
      answers: blueprint.answers.map(({ topic, question, answer, values, features_on, features_off }) => ({ topic, question, answer, values, features_on, features_off })),
      features: plan.requirements.coreFeatures.map((f) => f.id),
      plan,
      // the reviewed requirements (with what's assumed vs. confirmed) travel with the project
      spec: blueprint.spec,
      specText: blueprint.specText,
      // Same plan as before (coming back from Canvas.io or Code): keep the
      // design and the code. A new plan starts them afresh.
      ...(samePlan ? {} : { canvas: null, code: null }),
      stage: 'plan',
    });
    setPlanOpen(false);
    await playExit();
    router.push('/editor');
  };

  // ─── Send: read the request back, then start the discovery ─────────
  const handleSubmit = (e) => {
    e?.preventDefault?.();
    if (!prompt.trim() || isLoading) return;
    typeTween.current?.kill();

    setHistory(addToHistory({ prompt, mode, template: selectedTemplate, niche: needsNiche ? backendNiche : null }));
    if (template && prompt === template.prompt) trackTemplateUse(template);
    // A new description starts a new project; re-sending the same one keeps
    // the plan, design and code already made from it.
    if (loadProject()?.prompt !== prompt) startProject(prompt, { mode, template: selectedTemplate, stage: 'blueprint' });
    setIsLoading(true);
    setError('');
    const type = blueprint.data && !blueprint.stale ? blueprint.data.type : guessProductType(prompt, mode, template);
    setHandoffChips(requestChips({ prompt, template, type, features: featuresFor(type, blueprint.answers) }));
    blueprint.start();
  };

  // After the prompt is accepted, move the user to the follow-up in Blueprint
  // instead of dropping them back on the same description.
  const jumpToFollowup = useCallback(() => {
    // the floating workspace has the follow-up; don't pull focus behind it
    if (studioOpenRef.current) return;
    const target = document.getElementById('blueprint-followup') || document.getElementById('plan-panel');
    if (!target) return;
    target.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
    const answer = target.querySelector('button');
    if (answer) answer.focus({ preventScroll: true });
  }, []);

  const finishHandoff = () => {
    setHandoffChips(null);
    setIsLoading(false);
    setNextCue(true);
    // The whole discovery happens in the floating Blueprint.io workspace.
    setStudioOpen(true);
  };

  useEffect(() => {
    if (blueprint.answers.length > 0) setNextCue(false);
  }, [blueprint.answers.length]);

  // When the follow-up appears (or is still loading), bring it into view.
  useEffect(() => {
    if (!nextCue) return;
    if (blueprint.qStatus !== 'loading' && blueprint.qStatus !== 'ready') return;
    const id = window.setTimeout(jumpToFollowup, 80);
    return () => window.clearTimeout(id);
  }, [nextCue, blueprint.qStatus, blueprint.current?.topic, jumpToFollowup]);

  const handleKeyDown = (e) => {
    // Ctrl+Enter / Cmd+Enter submits; Shift+Enter or Enter adds a new line.
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const len = prompt.length;

  return (
    <div ref={rootRef} className={styles.root} data-pe-root>
      <a href="#describe" className={styles.skip}>Skip to the description</a>
      {prefs.cursor && <TargetCursor />}
      <ConsoleHeader />

      <div ref={shellRef} className={styles.shell}>
        <div className={styles.glow} aria-hidden="true" />
        <div className={styles.grid} aria-hidden="true" />
        {prefs.glyphs && <ShellGlyphs rootRef={shellRef} />}

        {/* ── Templates & history ───────────────────────────────────── */}
        <aside
          className={`${styles.side} ${styles.glass} ${styles.glassDeep}`}
          onPointerMove={trackGlass}
          aria-label="Templates and history"
          data-collapsed={sideCollapsed ? 'true' : 'false'}
          data-anim="side"
        >
          <Sidebar
            collapsed={sideCollapsed}
            onToggleCollapse={toggleSide}
            tab={sideTab}
            onTabChange={setSideTab}
            selectedTemplate={selectedTemplate}
            onPickTemplate={handleTemplateSelect}
            templateFeed={templateFeed}
            onScratch={startFromScratch}
            history={history}
            onReuse={reuseHistory}
            onRemove={(id) => setHistory(removeFromHistory(id))}
            onClearAll={() => setHistory(clearHistory())}
            disabled={isLoading}
            prefs={prefs}
            onPrefsChange={updatePrefs}
          />
        </aside>

        {/* ── Describe ──────────────────────────────────────────────── */}
        <main className={styles.main} id="main">
          <form className={styles.mainInner} onSubmit={handleSubmit} noValidate>
            <div className={`${styles.eyebrow} ${styles.label}`} data-anim="eyebrow">
              <span className={styles.liveDot} aria-hidden="true" />
              New project
            </div>
            <HeroWordmark />
            <RotatingLede lines={LEDES} data-anim="fade" />

            {/* ── Console: mode tabs joined to the description box ───────── */}
            <div className={styles.console} data-anim="fade">
              <div
                className={styles.consoleTabs}
                role="radiogroup"
                aria-label="What are you making?"
                onKeyDown={(e) => handleRadioKeys(e, MODES, mode, setMode)}
              >
                {MODES.map((m) => {
                  const Icon = MODE_ICONS[m.id];
                  const on = mode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      tabIndex={on ? 0 : -1}
                      className={styles.consoleTab}
                      onClick={() => setMode(m.id)}
                      title={m.desc}
                      disabled={isLoading}
                    >
                      <Icon size={16} aria-hidden="true" />
                      {m.label}
                    </button>
                  );
                })}
              </div>

              <div
                className={styles.composer}
                data-invalid={error ? 'true' : 'false'}
                data-handoff={handoffChips ? 'true' : undefined}
              >
                {/* Bolt, the robot guide, sitting on the box's top-right corner. */}
                <BoltGuide
                  prompt={prompt}
                  level={level}
                  mode={mode}
                  template={template}
                  isLoading={isLoading}
                  error={error}
                  shortcut={shortcut}
                  hidden={!!handoffChips}
                />
                <label htmlFor="describe" className={styles.composerLabel}>
                  Describe More
                </label>
                <textarea
                  id="describe"
                  ref={textareaRef}
                  className={styles.textarea}
                  value={prompt}
                  onChange={(e) => {
                    typeTween.current?.kill();
                    setPrompt(e.target.value);
                    setTemplate(null);
                    if (error) setError('');
                  }}
                  onKeyDown={handleKeyDown}
                  placeholder={PLACEHOLDERS[mode]}
                  aria-describedby="describe-help"
                  aria-invalid={error ? true : undefined}
                  disabled={isLoading}
                  maxLength={4000}
                />
                <div className={styles.composerBar}>
                  <div className={styles.toolGroup}>
                    {template && (
                      <span className={styles.toolChip} data-static="true">
                        <LayoutTemplate size={15} aria-hidden="true" />
                        {template.name}
                        <button
                          type="button"
                          className={styles.toolChipX}
                          onClick={startFromScratch}
                          aria-label={`Stop using the ${template.name} template`}
                        >
                          <X size={13} aria-hidden="true" />
                        </button>
                      </span>
                    )}
                    {needsNiche && (
                      <BackendPicker value={backendNiche} onChange={setBackendNiche} disabled={isLoading} />
                    )}
                    <div className={styles.meter} id="describe-help" aria-live="polite">
                      <span className={styles.meterTrack} aria-hidden="true">
                        <span ref={meterRef} className={styles.meterFill} />
                      </span>
                      <span className={styles.meterText}>
                        {hasPrompt ? DETAIL_LEVELS[level] : 'The more detail, the better'}
                      </span>
                    </div>
                  </div>
                  <div className={styles.toolGroup}>
                    {hasPrompt && <EstimateChip action="blueprint.generate" prompt={prompt} />}
                    <span className={styles.count} aria-label={`${len} of 4000 characters`}>
                      {len}/4000
                    </span>
                    {prompt && !isLoading && (
                      <button
                        type="button"
                        className={styles.toolIcon}
                        onClick={clearPrompt}
                        aria-label="Clear the description"
                        data-cursor="Clear"
                      >
                        <X size={16} aria-hidden="true" />
                      </button>
                    )}
                    <span ref={ctaRef} className={styles.sendWrap}>
                      <button
                        type="submit"
                        className={styles.send}
                        disabled={!hasPrompt || isLoading}
                        aria-busy={isLoading}
                        aria-label={isLoading ? 'Creating…' : `${currentMode.cta} (${shortcut} + Enter)`}
                        title={isLoading ? 'Creating…' : `${currentMode.cta} — ${shortcut} + Enter`}
                        data-cursor={isLoading ? undefined : currentMode.cta}
                      >
                        {isLoading ? (
                          <span className={styles.spinner} aria-hidden="true" />
                        ) : (
                          <ArrowUp size={18} strokeWidth={2.4} aria-hidden="true" />
                        )}
                      </button>
                    </span>
                  </div>
                </div>
                {handoffChips && <RequestHandoff chips={handoffChips} onDone={finishHandoff} />}
              </div>


              {nextCue && (
                <button type="button" className={styles.nextCue} onClick={() => setStudioOpen(true)}>
                  <span>
                    <strong>Prompt received.</strong> Continue in Blueprint.io.
                  </span>
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              )}

              {error && (
                <div ref={alertRef} className={styles.alert}>
                  <div className={styles.alertInner} role="alert">
                    <AlertCircle size={16} aria-hidden="true" />
                    <span>
                      <strong>We couldn’t create it this time.</strong> {error} Your description is
                      saved — press the arrow button to try again.
                    </span>
                  </div>
                </div>
              )}

              <div className={styles.ideas}>
                {IDEAS.map((idea) => (
                  <button
                    key={idea.short}
                    type="button"
                    className={styles.chip}
                    onClick={() => pickIdea(idea.text)}
                    data-cursor="Use idea"
                    disabled={isLoading}
                  >
                    <Lightbulb size={14} aria-hidden="true" />
                    {idea.short}
                  </button>
                ))}
              </div>
            </div>
          </form>
        </main>

        {/* ── Plan ──────────────────────────────────────────────────── */}
        <aside
          className={`${styles.plan} ${styles.glass} ${styles.glassDeep}`}
          onPointerMove={trackGlass}
          aria-label="Blueprint.io"
          data-collapsed={planCollapsed ? 'true' : 'false'}
          data-anim="plan"
        >
          <BlueprintPanel
            collapsed={planCollapsed}
            onToggleCollapse={togglePlan}
            mode={currentMode}
            template={template}
            sections={sections}
            prompt={prompt}
            hasPrompt={hasPrompt}
            loading={isLoading}
            blueprint={blueprint}
            onOpenCanvas={openCanvas}
            onViewPlan={() => setPlanOpen(true)}
            spotlight={nextCue}
          />
        </aside>

        <ConsoleFooter />
      </div>

      <div ref={curtainRef} className={styles.curtain} aria-hidden="true">
        <span ref={curtainTextRef} className={styles.curtainText}>Opening Canvas.io…</span>
      </div>

      <BlueprintStudio
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        blueprint={blueprint}
        typeInfo={PRODUCT_TYPES[blueprint.plan.data?.type || (blueprint.data && !blueprint.stale ? blueprint.data.type : guessProductType(prompt, mode, template))] || PRODUCT_TYPES.OTHER}
        onFinalise={() => {
          setStudioOpen(false);
          setPlanOpen(true);
        }}
      />

      <PlanSheet
        plan={blueprint.plan.data}
        open={planOpen && !!blueprint.plan.data}
        onClose={() => setPlanOpen(false)}
        action={blueprint.plan.status === 'ready' ? { label: 'Open Canvas.io', onClick: openCanvas } : null}
        onDesignChange={blueprint.plan.status === 'ready' ? blueprint.updateDesign : undefined}
      />
    </div>
  );
}
