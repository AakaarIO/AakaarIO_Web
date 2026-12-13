'use client';

/**
 * Settings — everything a person can control, in one place.
 * ----------------------------------------------------------
 *   Assistants    Bolt (builder guide), Arix (Canvas agent), sign-in mascots
 *   Appearance    Canvas editor theme per mode; builder cursor & glyphs
 *   Motion        an app-wide "Reduce motion" on top of the system setting
 *   Account       who's signed in; sign out
 *   Data          prompt history, recent icons, reset everything
 *
 * Saved in this browser and applied straight away — in this tab and any
 * other open tab. App-wide switches live in lib/userSettings.js; older
 * per-feature keys (Arix's canvas tips, the builder's cursor/glyphs, the
 * editor theme) are read and written where those features already keep them.
 *
 * Design: design-kit/08-THEME-DARK-DEVTOOL.md + 06-PRODUCT-UI.md, in the
 * builder's own shell (prompt-entry.module.css): the same glow, dot grid
 * and glyph field, a glass side panel (sections) and a glass summary panel
 * (your setup at a glance) around the settings — page header, cards with
 * 44px+ rows, switches, a segmented control, a quiet "Saved" toast. The
 * builder's cursor / glyph preferences apply here too. Motion stays at
 * feedback level (≤ 200ms).
 */

import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Bird, Bot, Cat, PawPrint, Sparkles, Palette, MousePointer2, Hash, Wind, UserRound, Database, Check, RotateCcw, LogOut, LogIn, Moon, Sun, History, Shapes, CreditCard, Coins, KeyRound, ArrowLeft, ArrowUpRight, Hammer, LayoutTemplate } from 'lucide-react';
import { useUserSettings, setSettings, resetSettings, DEFAULT_SETTINGS } from '@/lib/userSettings';
import { loadHistory, clearHistory } from '../prompt-entry/_components/history';
import ConsoleHeader from '../prompt-entry/_components/ConsoleHeader';
import ShellGlyphs from '../prompt-entry/_components/ShellGlyphs';
import { trackGlass } from '../prompt-entry/_components/motionBase';
import pe from '../prompt-entry/prompt-entry.module.css';
import BillingCard from './BillingCard';
import CreditsCard from './CreditsCard';
import PasswordCard from './PasswordCard';
import s from './settings.module.css';
import { confirmAction } from '@/components/kit/store';

// The custom cursor (GSAP) is decoration: it loads after the page, not with it.
const TargetCursor = dynamic(() => import('../prompt-entry/_components/TargetCursor'), { ssr: false });

// Older per-feature keys, kept where those features read them.
const ARIX_TIPS_KEY = 'aakaario:arix:tips';
const BUILDER_PREFS_KEY = 'aakaario:prompt-prefs';
const EDITOR_THEMES_KEY = 'canvasio:themes';
const RECENT_ICONS_KEY = 'aakaario:icons:recent';
const BUILDER_DEFAULTS = { cursor: true, glyphs: true };
const THEME_DEFAULTS = { simple: 'light', pro: 'dark' };

const SECTIONS = [
  { id: 'assistants', label: 'Assistants', Icon: Bot },
  { id: 'appearance', label: 'Appearance', Icon: Palette },
  { id: 'motion', label: 'Motion', Icon: Wind },
  { id: 'account', label: 'Account', Icon: UserRound },
  { id: 'password', label: 'Password', Icon: KeyRound },
  { id: 'billing', label: 'Billing', Icon: CreditCard },
  { id: 'credits', label: 'Credits & usage', Icon: Coins },
  { id: 'data', label: 'Data', Icon: Database },
];

// --- small storage helpers for the older keys ---------------------------------
function readJson(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null');
    return v ?? fallback;
  } catch {
    return fallback;
  }
}
function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked — applies for this visit only */
  }
}
// The signed-in email, from the JWT's payload (display only).
function signedInAs() {
  try {
    const token = localStorage.getItem('authToken');
    if (!token) return null;
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return { email: payload.email || 'Signed in' };
  } catch {
    return null;
  }
}

// --- controls -------------------------------------------------------------------
function Switch({ checked, onChange, label, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={s.switch}
    >
      <span className={s.knob} />
    </button>
  );
}

function Segmented({ value, options, onChange, label }) {
  return (
    <div role="radiogroup" aria-label={label} className={s.segmented}>
      {options.map(({ value: v, label: l, Icon }) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={s.segment}>
          {Icon && <Icon size={14} aria-hidden="true" />}
          {l}
        </button>
      ))}
    </div>
  );
}

function Row({ icon: Icon, title, desc, children, sub, disabled }) {
  return (
    <div className={s.row} data-sub={sub ? 'true' : undefined} data-disabled={disabled ? 'true' : undefined}>
      {Icon && (
        <span className={s.rowIcon} aria-hidden="true">
          <Icon size={16} />
        </span>
      )}
      <div className={s.rowText}>
        <div className={s.rowTitle}>{title}</div>
        {desc && <div className={s.rowDesc}>{desc}</div>}
      </div>
      <div className={s.rowControl}>{children}</div>
    </div>
  );
}

function Card({ id, eyebrow, title, desc, children, wide }) {
  return (
    <section id={id} className={s.card} data-wide={wide ? 'true' : undefined} aria-labelledby={`${id}-title`}>
      <header className={s.cardHead}>
        <span className={s.eyebrow}>{eyebrow}</span>
        <h2 id={`${id}-title`} className={s.cardTitle}>
          {title}
        </h2>
        {desc && <p className={s.cardDesc}>{desc}</p>}
      </header>
      <div className={s.rows}>{children}</div>
    </section>
  );
}

// --- page ------------------------------------------------------------------------
export default function SettingsPage() {
  const settings = useUserSettings();

  // Older keys, loaded after mount (browser storage).
  const [arixTips, setArixTips] = useState(true);
  const [builder, setBuilder] = useState(BUILDER_DEFAULTS);
  const [themes, setThemes] = useState(THEME_DEFAULTS);
  const [account, setAccount] = useState(undefined); // undefined = not read yet
  const [historyCount, setHistoryCount] = useState(0);
  const [recentIcons, setRecentIcons] = useState(0);
  const [systemReduced, setSystemReduced] = useState(false);
  const [active, setActive] = useState('assistants');
  const [toast, setToast] = useState(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const toastTimer = useRef(0);
  const navPinned = useRef(0); // after a #section jump, keep that section lit while the page settles
  const shellRef = useRef(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setArixTips(readJson(ARIX_TIPS_KEY, true) !== false);
      setBuilder({ ...BUILDER_DEFAULTS, ...readJson(BUILDER_PREFS_KEY, {}) });
      const th = readJson(EDITOR_THEMES_KEY, null);
      setThemes(th?.simple && th?.pro ? th : THEME_DEFAULTS);
      setAccount(signedInAs());
      setHistoryCount(loadHistory().length);
      setRecentIcons(readJson(RECENT_ICONS_KEY, []).length);
      setSystemReduced(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      // /settings#password (from sign-in's "Forgot password?") — the cards render after mount
      const id = window.location.hash.slice(1);
      if (SECTIONS.some((x) => x.id === id)) {
        setTimeout(() => {
          navPinned.current = Date.now() + 1500;
          document.getElementById(id)?.scrollIntoView({ block: 'start' });
          setActive(id);
        }, 60);
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);

  // Highlight the section in view in the side nav.
  useEffect(() => {
    const els = SECTIONS.map((x) => document.getElementById(x.id)).filter(Boolean);
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top && Date.now() > navPinned.current) setActive(top.target.id);
      },
      { rootMargin: '-80px 0px -55% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  const saved = (text = 'Saved') => {
    clearTimeout(toastTimer.current);
    setToast(text);
    toastTimer.current = setTimeout(() => setToast(null), 2200);
  };
  const set = (patch) => {
    setSettings(patch);
    saved();
  };

  const setTips = (v) => {
    setArixTips(v);
    writeJson(ARIX_TIPS_KEY, v);
    saved();
  };
  const setBuilderPref = (patch) => {
    const next = { ...builder, ...patch };
    setBuilder(next);
    writeJson(BUILDER_PREFS_KEY, next);
    saved();
  };
  const setTheme = (mode, value) => {
    const next = { ...themes, [mode]: value };
    setThemes(next);
    writeJson(EDITOR_THEMES_KEY, next);
    saved();
  };
  const signOut = async () => {
    if (!(await confirmAction({ title: 'Sign out on this device?', text: 'You can sign back in any time.', confirmLabel: 'Sign out', destructive: false }))) return;
    try {
      localStorage.removeItem('authToken');
    } catch {
      /* storage blocked */
    }
    setAccount(null);
    saved('Signed out');
  };
  const clearPrompts = async () => {
    if (!(await confirmAction({ title: 'Clear your prompt history?', text: `${historyCount} saved prompt${historyCount === 1 ? '' : 's'} on this device will be removed. Projects aren’t affected.`, confirmLabel: 'Clear history' }))) return;
    clearHistory();
    setHistoryCount(0);
    saved('History cleared');
  };
  const clearIcons = async () => {
    if (!(await confirmAction({ title: 'Clear recent icons?', text: 'The editor’s recently used icons list starts empty again.', confirmLabel: 'Clear' }))) return;
    try {
      localStorage.removeItem(RECENT_ICONS_KEY);
    } catch {
      /* storage blocked */
    }
    setRecentIcons(0);
    saved('Recent icons cleared');
  };
  const resetAll = async () => {
    setConfirmReset(true);
    const ok = await confirmAction({ title: 'Reset every setting?', text: 'Assistants, motion, editor themes and builder preferences go back to their defaults. Your account and projects aren’t touched.', confirmLabel: 'Reset settings' });
    setConfirmReset(false);
    if (!ok) return;
    resetSettings();
    [ARIX_TIPS_KEY, BUILDER_PREFS_KEY, EDITOR_THEMES_KEY].forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {
        /* storage blocked */
      }
    });
    setArixTips(true);
    setBuilder(BUILDER_DEFAULTS);
    setThemes(THEME_DEFAULTS);
    setConfirmReset(false);
    saved('Settings reset');
  };

  const changed = useMemo(() => Object.keys(DEFAULT_SETTINGS).some((k) => settings[k] !== DEFAULT_SETTINGS[k]), [settings]);
  const isDefault = !changed && arixTips && builder.cursor && builder.glyphs && themes.simple === 'light' && themes.pro === 'dark';
  const themeOptions = [
    { value: 'light', label: 'Light', Icon: Sun },
    { value: 'dark', label: 'Dark', Icon: Moon },
  ];

  const on = (v) => (v ? 'On' : 'Off');
  const summary = [
    { label: 'Bolt', value: on(settings.bolt), ok: settings.bolt },
    { label: 'Pip', value: on(settings.pip), ok: settings.pip },
    { label: 'Bolt (Maintenance)', value: on(settings.boltMaint), ok: settings.boltMaint },
    { label: 'Remy', value: on(settings.miso), ok: settings.miso },
    { label: 'Arix', value: on(settings.arix), ok: settings.arix },
    { label: 'Sign-in mascots', value: on(settings.authMascots), ok: settings.authMascots },
    { label: 'Editor theme', value: `${themes.simple === 'dark' ? 'Dark' : 'Light'} · ${themes.pro === 'dark' ? 'Dark' : 'Light'}`, hint: 'Simple · Pro' },
    { label: 'Motion', value: settings.reduceMotion || systemReduced ? 'Reduced' : 'Full' },
  ];

  return (
    <div className={`${pe.root} ${s.page}`}>
      <a href="#settings-main" className={pe.skip}>
        Skip to settings
      </a>
      {builder.cursor && <TargetCursor />}
      <ConsoleHeader showNav={false} />

      {/* Same shell as the builder: glow, dot grid and glyph field behind a
          glass side panel, the settings, and a glass summary panel. */}
      <div ref={shellRef} className={s.shell}>
        <div className={pe.glow} aria-hidden="true" />
        <div className={pe.grid} aria-hidden="true" />
        {builder.glyphs && <ShellGlyphs rootRef={shellRef} />}

        {/* ── left: sections ── */}
        <aside className={`${s.side} ${pe.glass} ${pe.glassDeep}`} onPointerMove={trackGlass} aria-label="Settings sections">
          <div className={s.sideInner}>
            {/* Back always goes to the Canvas editor */}
            <Link href="/editor" className={s.back} data-cursor="Canvas">
              <ArrowLeft size={15} aria-hidden="true" /> Back to Canvas
            </Link>
            {/* Straight to plans and credit packs, without the landing page */}
            <Link href="/pricing" className={s.back} data-cursor="Pricing">
              <CreditCard size={15} aria-hidden="true" /> Plans &amp; pricing
            </Link>
            <span className={s.sideLabel}>Settings</span>
            <nav className={s.nav}>
              {SECTIONS.map(({ id, label, Icon }) => (
                <a key={id} href={`#${id}`} className={s.navLink} aria-current={active === id ? 'true' : undefined}>
                  <Icon size={16} aria-hidden="true" />
                  {label}
                </a>
              ))}
            </nav>
            <p className={s.sideNote}>
              <Check size={13} aria-hidden="true" /> Changes save automatically
            </p>
          </div>
        </aside>

        {/* ── middle: the settings ── */}
        <main id="settings-main" className={s.main}>
          <div className={s.mainInner}>
            {/* Hero, set like the builder's "BuildIO": the same eyebrow with a
                live dot, and a Sora wordmark whose lead letter tilts with a
                glow and whose "i" dot bounces on hover. */}
            <header className={s.pageHead}>
              <div className={`${pe.eyebrow} ${pe.label}`}>
                <span className={pe.liveDot} aria-hidden="true" />
                Preferences
              </div>
              <div className={`${pe.heroMark} ${s.heroMark}`}>
                <h1 className={pe.wordmark} aria-label="SettingsIO">
                  <span className={pe.wordLine} aria-hidden="true">
                    <span className={pe.letter}>
                      <span className={pe.letterLead}>S</span>
                    </span>
                    <span className={pe.letter}>e</span>
                    <span className={pe.letter}>t</span>
                    <span className={pe.letter}>t</span>
                    <span className={pe.letter}>
                      {'ı'}
                      <span className={pe.iDot} />
                    </span>
                    <span className={pe.letter}>n</span>
                    <span className={pe.letter}>g</span>
                    <span className={pe.letter}>s</span>
                    <span className={`${pe.letter} ${pe.letterAccent}`}>IO</span>
                  </span>
                </h1>
              </div>
              <p className={pe.lede}>Choose how AakaarIO looks and behaves for you. Changes apply straight away and are saved in this browser.</p>
            </header>

            <div className={s.cards}>
              <Card wide id="assistants" eyebrow="01 · Assistants" title="Your assistants" desc="The mascots that guide you around the app.">
                <Row icon={Bot} title="Bolt on the builder" desc="The robot on the prompt box who tips you on writing a better description.">
                  <Switch label="Bolt on the builder" checked={settings.bolt} onChange={(v) => set({ bolt: v })} />
                </Row>
                <Row sub disabled={!settings.bolt} title="Explains what you hover" desc="A one-line explanation of the parts of the page worth knowing — once each.">
                  <Switch label="Bolt explains what you hover" checked={settings.boltExplain} disabled={!settings.bolt} onChange={(v) => set({ boltExplain: v })} />
                </Row>
                <Row sub disabled={!settings.bolt} title="Idle activities" desc="Walks along the box, works on his laptop, listens to music while you think.">
                  <Switch label="Bolt's idle activities" checked={settings.boltRoutine} disabled={!settings.bolt} onChange={(v) => set({ boltRoutine: v })} />
                </Row>

                <Row icon={Bird} title="Pip on DeployerIO" desc="The penguin on the deploy box who explains each step and cheers when your site goes live.">
                  <Switch label="Pip on DeployerIO" checked={settings.pip} onChange={(v) => set({ pip: v })} />
                </Row>
                <Row sub disabled={!settings.pip} title="Explains what you hover" desc="A one-line explanation of sources, environments, domains and more — once each.">
                  <Switch label="Pip explains what you hover" checked={settings.pipExplain} disabled={!settings.pip} onChange={(v) => set({ pipExplain: v })} />
                </Row>
                <Row sub disabled={!settings.pip} title="Idle activities" desc="Waddles along the box, works on the laptop, listens to music while you decide.">
                  <Switch label="Pip's idle activities" checked={settings.pipRoutine} disabled={!settings.pip} onChange={(v) => set({ pipRoutine: v })} />
                </Row>

                <Row icon={Bot} title="Bolt on MaintenanceIO" desc="Bolt on the Projects panel, keeping watch over all your projects — he speaks up when one goes critical.">
                  <Switch label="Bolt on MaintenanceIO" checked={settings.boltMaint} onChange={(v) => set({ boltMaint: v })} />
                </Row>
                <Row sub disabled={!settings.boltMaint} title="Explains what you hover" desc="Projects, the Fix Center and Bolt & Remy tasks — and he talks with Remy about what's happening.">
                  <Switch label="Bolt explains what you hover on MaintenanceIO" checked={settings.boltMaintExplain} disabled={!settings.boltMaint} onChange={(v) => set({ boltMaintExplain: v })} />
                </Row>
                <Row sub disabled={!settings.boltMaint} title="Idle activities" desc="Strolls along the panel, works on his laptop, skates, does jumping jacks and listens to music while all is well.">
                  <Switch label="Bolt's idle activities on MaintenanceIO" checked={settings.boltMaintRoutine} disabled={!settings.boltMaint} onChange={(v) => set({ boltMaintRoutine: v })} />
                </Row>

                <Row icon={PawPrint} title="Remy on MaintenanceIO" desc="The cat on the monitoring panel who tells you what needs attention and cheers when incidents are resolved.">
                  <Switch label="Remy on MaintenanceIO" checked={settings.miso} onChange={(v) => set({ miso: v })} />
                </Row>
                <Row sub disabled={!settings.miso} title="Explains what you hover" desc="Monitoring components, health metrics, incidents and costs — with their real status.">
                  <Switch label="Remy explains what you hover" checked={settings.misoExplain} disabled={!settings.miso} onChange={(v) => set({ misoExplain: v })} />
                </Row>
                <Row sub disabled={!settings.miso} title="Idle activities" desc="Strolls along the panel, works on the laptop, does jumping jacks, skates and listens to music while all is quiet.">
                  <Switch label="Remy's idle activities" checked={settings.misoRoutine} disabled={!settings.miso} onChange={(v) => set({ misoRoutine: v })} />
                </Row>

                <Row icon={Cat} title="Arix in the Canvas editor" desc="The fox agent in the editor's corner. Off hides him; his chat still opens from “Ask Arix”.">
                  <Switch label="Arix in the Canvas editor" checked={settings.arix} onChange={(v) => set({ arix: v })} />
                </Row>
                <Row sub disabled={!settings.arix} title="Canvas tips" desc="Speech-bubble tips, design-check insights and one-click fixes.">
                  <Switch label="Arix canvas tips" checked={arixTips} disabled={!settings.arix} onChange={setTips} />
                </Row>
                <Row sub disabled={!settings.arix} title="Idle activities" desc="Strolls, sketches, coffee breaks, naps when you step away.">
                  <Switch label="Arix's idle activities" checked={settings.arixRoutine} disabled={!settings.arix} onChange={(v) => set({ arixRoutine: v })} />
                </Row>

                <Row icon={Sparkles} title="Sign-in mascots" desc="The 3D characters on the sign-in and sign-up pages.">
                  <Switch label="Sign-in mascots" checked={settings.authMascots} onChange={(v) => set({ authMascots: v })} />
                </Row>
              </Card>

              <Card id="appearance" eyebrow="02 · Appearance" title="Appearance" desc="How the editor and the builder look.">
                <Row icon={Sun} title="Editor — Simple mode" desc="Theme in Simple mode.">
                  <Segmented label="Simple mode theme" value={themes.simple} options={themeOptions} onChange={(v) => setTheme('simple', v)} />
                </Row>
                <Row icon={Moon} title="Editor — Pro mode" desc="Theme in Pro mode.">
                  <Segmented label="Pro mode theme" value={themes.pro} options={themeOptions} onChange={(v) => setTheme('pro', v)} />
                </Row>
                <Row icon={MousePointer2} title="Target cursor" desc="Brackets that lock onto buttons on the builder.">
                  <Switch label="Builder target cursor" checked={builder.cursor} onChange={(v) => setBuilderPref({ cursor: v })} />
                </Row>
                <Row icon={Hash} title="Background glyphs" desc="The glowing characters behind the builder.">
                  <Switch label="Builder background glyphs" checked={builder.glyphs} onChange={(v) => setBuilderPref({ glyphs: v })} />
                </Row>
              </Card>

              <Card id="motion" eyebrow="03 · Motion" title="Motion & accessibility" desc="For a calmer screen, or if movement makes you uncomfortable.">
                <Row
                  icon={Wind}
                  title="Reduce motion"
                  desc={systemReduced ? 'Your system already asks for reduced motion — this is on everywhere regardless.' : 'Stops the mascots’ movement and decorative animation across the app.'}
                >
                  <Switch label="Reduce motion" checked={settings.reduceMotion || systemReduced} disabled={systemReduced} onChange={(v) => set({ reduceMotion: v })} />
                </Row>
              </Card>

              <Card id="account" eyebrow="04 · Account" title="Account">
                {account === undefined ? (
                  <Row icon={UserRound} title="Checking…" />
                ) : account ? (
                  <Row icon={UserRound} title={account.email} desc="Signed in on this browser.">
                    <button type="button" className={s.btnDanger} onClick={signOut}>
                      <LogOut size={14} aria-hidden="true" /> Sign out
                    </button>
                  </Row>
                ) : (
                  <Row icon={UserRound} title="Not signed in" desc="Sign in to save projects and use the AI agents.">
                    <Link href="/login?next=/settings" className={s.btn}>
                      <LogIn size={14} aria-hidden="true" /> Sign in
                    </Link>
                  </Row>
                )}
              </Card>

              <Card
                id="password"
                eyebrow="05 · Password"
                title="Password"
                desc={account ? 'Change your password, or reset it with a code sent to your email.' : 'Forgot your password? Reset it with a code sent to your email.'}
              >
                {account === undefined ? <Row icon={KeyRound} title="Checking…" /> : <PasswordCard key={account ? 'in' : 'out'} account={account} />}
                {account && (
                  <Row icon={KeyRound} title="Two-step verification" desc="A code from your phone when you sign in. ORION’s vault needs it.">
                    <Link href="/workspace/verify?setup=1" className={s.btn}>Set up or check</Link>
                  </Row>
                )}
              </Card>

              <Card id="billing" eyebrow="06 · Billing" title="Plan & billing" desc="Your plan, add-ons, usage and orders. Prices exclude GST.">
                {account === undefined ? <Row icon={CreditCard} title="Checking…" /> : <BillingCard signedIn={!!account} />}
              </Card>

              <Card wide id="credits" eyebrow="07 · Credits" title="Credits & usage" desc="What your AI tasks used, measured from each model call. Reserved credits return when a task ends.">
                {account === undefined ? <Row icon={Coins} title="Checking…" /> : <CreditsCard signedIn={!!account} />}
              </Card>

              <Card id="data" eyebrow="08 · Data" title="Data on this browser" desc="Nothing here leaves your device.">
                <Row icon={History} title="Prompt history" desc={historyCount ? `${historyCount} saved description${historyCount === 1 ? '' : 's'}.` : 'No saved descriptions.'}>
                  <button type="button" className={s.btn} onClick={clearPrompts} disabled={!historyCount}>
                    Clear
                  </button>
                </Row>
                <Row icon={Shapes} title="Recent icons" desc={recentIcons ? `${recentIcons} icon${recentIcons === 1 ? '' : 's'} in the editor.` : 'No recent icons.'}>
                  <button type="button" className={s.btn} onClick={clearIcons} disabled={!recentIcons}>
                    Clear
                  </button>
                </Row>
                <Row icon={RotateCcw} title="Reset all settings" desc="Everything on this page back to default.">
                  <button type="button" className={confirmReset ? s.btnDanger : s.btn} onClick={resetAll} disabled={isDefault}>
                    Reset
                  </button>
                </Row>
              </Card>
            </div>
          </div>
        </main>

        {/* ── right: live summary ── */}
        <aside className={`${s.summary} ${pe.glass} ${pe.glassDeep}`} onPointerMove={trackGlass} aria-label="Your setup">
          <div className={s.sideInner}>
            <span className={s.sideLabel}>Your setup</span>
            <dl className={s.sumList}>
              {summary.map(({ label, value, ok, hint }) => (
                <div key={label} className={s.sumRow}>
                  <dt>
                    {label}
                    {hint && <span className={s.sumHint}>{hint}</span>}
                  </dt>
                  <dd data-state={ok === undefined ? undefined : ok ? 'on' : 'off'}>{value}</dd>
                </div>
              ))}
            </dl>

            <div className={s.sumAccount}>
              <span className={s.avatar} aria-hidden="true">
                {account?.email ? account.email[0].toUpperCase() : <UserRound size={16} />}
              </span>
              <span className={s.sumAccountText}>
                <strong>{account?.email || 'Not signed in'}</strong>
                <span>{account ? 'Signed in' : 'Sign in to save projects'}</span>
              </span>
            </div>

            <div className={s.sumLinks}>
              <Link href="/prompt-entry" className={s.sumLink} data-cursor="Build">
                <Hammer size={15} aria-hidden="true" /> Back to Build <ArrowUpRight size={14} aria-hidden="true" />
              </Link>
              <Link href="/editor" className={s.sumLink} data-cursor="Canvas">
                <LayoutTemplate size={15} aria-hidden="true" /> Open Canvas <ArrowUpRight size={14} aria-hidden="true" />
              </Link>
            </div>

            <p className={s.sideNote}>Saved in this browser only — nothing leaves your device.</p>
          </div>
        </aside>
      </div>

      <div className={s.toast} data-show={toast ? 'true' : undefined} role="status" aria-live="polite">
        {toast && (
          <>
            <Check size={14} aria-hidden="true" /> {toast}
          </>
        )}
      </div>
    </div>
  );
}
