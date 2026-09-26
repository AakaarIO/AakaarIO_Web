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
 * curtain wipe when handing off to the editor. All of it is skipped under
 * prefers-reduced-motion.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import gsap from 'gsap';
import { AlertCircle, ArrowUp, Globe, Layers, LayoutTemplate, Lightbulb, Server, X } from 'lucide-react';
import { setNavState, takeNavState } from '@/lib/navState';
import styles from './prompt-entry.module.css';
import ConsoleHeader from './_components/ConsoleHeader';
import ConsoleFooter from './_components/ConsoleFooter';
import BlueprintPanel from './_components/BlueprintPanel';
import { featuresFor, guessProductType, useBlueprintSession } from './_components/blueprint';
import Sidebar from './_components/Sidebar';
import BackendPicker from './_components/BackendPicker';
import { addToHistory, clearHistory, loadHistory, removeFromHistory } from './_components/history';
import TargetCursor from './_components/TargetCursor';
import HeroWordmark from './_components/HeroWordmark';
import ShellGlyphs from './_components/ShellGlyphs';
import RotatingLede from './_components/RotatingLede';
import { BUILD_STEPS, IDEAS, LEDES, MODES, NICHES, TEMPLATES, detectSections } from './_components/data';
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

// Turns raw errors into something a non-technical person can act on. The
// original error is still logged to the console for debugging.
function friendlyError(err) {
  const message = err?.message || '';
  if (/failed to fetch|networkerror|load failed/i.test(message)) {
    return 'We couldn’t reach our servers. Check your internet connection and try again.';
  }
  if (!message || err instanceof TypeError || /undefined|parse url|unexpected token/i.test(message)) {
    return 'Something went wrong on our side. Please try again in a minute.';
  }
  return message;
}

export default function PromptEntry() {
  const router = useRouter();

  const [prompt, setPrompt] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState(null);
  const [mode, setMode] = useState('frontend'); // 'frontend' | 'backend' | 'fullstack'
  const [backendNiche, setBackendNiche] = useState('REST CRUD API');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [step, setStep] = useState(0);
  const [shortcut, setShortcut] = useState('Ctrl');
  const [history, setHistory] = useState([]);
  const [prefs, setPrefs] = useState(DEFAULT_PREFS);
  const [sideTab, setSideTab] = useState('templates');

  const rootRef = useRef(null);
  const shellRef = useRef(null);
  const textareaRef = useRef(null);
  const alertRef = useRef(null);
  const meterRef = useRef(null);
  const ctaRef = useRef(null);
  const curtainRef = useRef(null);
  const curtainTextRef = useRef(null);
  const typeTween = useRef(null);
  const stepTimer = useRef(null);
  const leaving = useRef(false);

  const currentMode = MODES.find((m) => m.id === mode);
  const template = TEMPLATES.find((t) => t.id === selectedTemplate) || null;
  const needsNiche = mode !== 'frontend';
  const sections = useMemo(() => detectSections(prompt), [prompt]);
  const level = detailLevel(prompt, sections.length);
  const hasPrompt = prompt.trim().length > 0;
  const blueprint = useBlueprintSession(prompt, mode);

  // Prefill from the landing-page hero's "Start with AI" handoff, if any.
  // Read-once: takeNavState clears it so a refresh doesn't keep re-filling
  // over whatever the user has since typed here.
  useEffect(() => {
    const stashed = takeNavState('heroPrompt');
    if (stashed && stashed.prompt) setPrompt(stashed.prompt);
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
      clearInterval(stepTimer.current);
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
    setSelectedTemplate(h.template && TEMPLATES.some((t) => t.id === h.template) ? h.template : null);
    setError('');
    typeIn(h.prompt);
    showTextbox();
  };

  const handleTemplateSelect = (t) => {
    setSelectedTemplate(t.id);
    setError('');
    typeIn(t.prompt);
    showTextbox();
  };

  const startFromScratch = () => {
    typeTween.current?.kill();
    if (template && prompt === template.prompt) setPrompt('');
    setSelectedTemplate(null);
    textareaRef.current?.focus();
  };

  const pickIdea = (text) => {
    setSelectedTemplate(null);
    setError('');
    typeIn(text);
  };

  const clearPrompt = () => {
    typeTween.current?.kill();
    setPrompt('');
    setSelectedTemplate(null);
    setError('');
    textareaRef.current?.focus();
  };

  // ─── Canva.io: open the canvas editor with the blueprint ───────────
  // Stored under its own 'blueprint' key so the editor's usual handoff
  // ('editor': generated elements / files) is left untouched.
  const openCanvas = () => {
    const ai = blueprint.data && !blueprint.stale ? blueprint.data : null;
    const type = ai ? ai.type : guessProductType(prompt, mode);
    setNavState('blueprint', {
      prompt,
      fullPrompt: blueprint.fullPrompt,
      mode,
      template: selectedTemplate,
      niche: needsNiche ? backendNiche : null,
      productType: type,
      answers: blueprint.answers.map(({ id, question, answer }) => ({ id, question, answer })),
      features: featuresFor(type, blueprint.answers).map((f) => f.id),
      blueprint: ai ? ai.raw : null,
    });
    router.push('/editor');
  };

  // ─── Hand-off to the editor ────────────────────────────────────────
  const playExit = () =>
    new Promise((resolve) => {
      if (prefersReducedMotion() || !curtainRef.current) {
        resolve();
        return;
      }
      gsap
        .timeline({ onComplete: resolve })
        .to(curtainRef.current, { scaleY: 1, duration: 0.6, ease: EASE.inOutQuart })
        .to(curtainTextRef.current, { opacity: 1, duration: 0.3 }, '-=0.15');
    });

  const goToEditor = async (state) => {
    clearInterval(stepTimer.current);
    setStep(BUILD_STEPS.length - 1);
    setNavState('editor', state);
    leaving.current = true;
    await playExit();
    router.push('/editor');
  };

  const handleSubmit = async (e) => {
    e?.preventDefault?.();
    if (!prompt.trim() || isLoading) return;
    typeTween.current?.kill();

    setHistory(addToHistory({ prompt, mode, template: selectedTemplate, niche: needsNiche ? backendNiche : null }));

    setIsLoading(true);
    setError('');
    setStep(0);
    clearInterval(stepTimer.current);
    // The API answers in one go, so the first steps advance on a timer and
    // wait on "Building it" until the response arrives.
    stepTimer.current = setInterval(() => setStep((s) => Math.min(s + 1, 2)), 1400);

    // What gets built: the description plus any follow-up answers.
    const description = blueprint.fullPrompt;

    try {
      const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000';

      if (mode === 'backend') {
        // Backend generator flow
        const response = await fetch(`${baseUrl}${process.env.NEXT_PUBLIC_API_BACKEND_GENERATE}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${localStorage.getItem('authToken')}`,
          },
          body: JSON.stringify({ description, niche: backendNiche }),
        });
        if (!response.ok) {
          const data = await response.json();
          throw new Error(data.error || 'Backend generation failed');
        }
        const data = await response.json();
        await goToEditor({ mode: 'backend', files: data.files, prompt, niche: backendNiche });
      } else if (mode === 'fullstack') {
        // Full Stack — calls both APIs via unified endpoint
        const response = await fetch(`${baseUrl}${process.env.NEXT_PUBLIC_API_GENERATE_FULL}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            description,
            niche: selectedTemplate || 'SaaS Dashboard',
            backend_niche: backendNiche,
          }),
        });
        if (!response.ok) {
          const data = await response.json();
          throw new Error(data.error || 'Full stack generation failed');
        }
        const data = await response.json();
        await goToEditor({
          mode: 'fullstack',
          elements: data.elements,
          files: data.files,
          prompt,
          metadata: data.metadata,
        });
      } else {
        // Frontend flow
        const response = await fetch(`${baseUrl}${process.env.NEXT_PUBLIC_API_PROMPT_ENTRY}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: description, template: selectedTemplate }),
        });
        if (!response.ok) {
          router.push('/login');
          return;
        }
        const data = await response.json();
        await goToEditor({ prompt, generatedElements: data.elements });
      }
    } catch (err) {
      console.error('[prompt-entry] generation failed:', err);
      setError(friendlyError(err));
    } finally {
      clearInterval(stepTimer.current);
      if (!leaving.current) setIsLoading(false);
    }
  };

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

              <div className={styles.composer} data-invalid={error ? 'true' : 'false'}>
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
                    setSelectedTemplate(null);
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
              </div>

              {isLoading && (
                <p className={styles.statusInline} aria-hidden="true">
                  Step {step + 1} of {BUILD_STEPS.length}: {BUILD_STEPS[step]}…
                </p>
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
            step={step}
            blueprint={blueprint}
            onOpenCanvas={openCanvas}
          />
        </aside>

        <ConsoleFooter />
      </div>

      <div ref={curtainRef} className={styles.curtain} aria-hidden="true">
        <span ref={curtainTextRef} className={styles.curtainText}>Opening the editor…</span>
      </div>
    </div>
  );
}
