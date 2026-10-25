'use client';

/**
 * /workspace/crm — ORION, AakaarIO's CRM. Opened by the planet orb in the header.
 *
 *   1. splash   ORION's mark while we ask the API who's signing in and what the plan includes
 *   2. sign in  "Continue as …" with the AakaarIO account — and exactly what ORION will receive
 *               (signed out: continue with AakaarIO; no CRM on the plan: see plans;
 *               bridge not configured: said plainly)
 *   3. set up   verify the account → apply the plan → bring in the AakaarIO data →
 *               open the workspace (a one-time, 60-second sign-in link to the CRM)
 *
 * The CRM itself is a separate app (ORION_WEB_URL on the API). lib/orion.js talks
 * to API-Server/app/api/orion.py; nothing here is stored in the browser.
 */

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowLeft, ArrowRight, BarChart3, Boxes, Check, CreditCard, HeartPulse, Loader2, LockKeyhole, RotateCcw, ShieldCheck, UserRound, Users, Workflow } from 'lucide-react';
import { useRouter } from '@/lib/navigate';
import { CRM_PATH, WARP_KEY, orionApi } from '@/lib/orion';
import s from './crm.module.css';

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;
const SPLASH_MIN = 1500; // ms — long enough to read, short enough not to wait on
const STEP_MIN = 650; // ms per setup step, so each one can be followed
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ORION_PLAN = { orion_pro: 'ORION Pro', orion_basic: 'ORION Basic' };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const FEATURES = [
  { Icon: Users, title: 'Customers & deals', copy: 'Leads, contacts and pipelines for the apps you launch.' },
  { Icon: HeartPulse, title: 'App health', copy: 'Maintenance alerts from AakaarIO become tasks for your team.' },
  { Icon: Workflow, title: 'Automations', copy: 'Workflows and connectors — Slack, Gmail, GitHub and more.' },
  { Icon: BarChart3, title: 'Nova AI insights', copy: 'Ask questions about your customers in plain words.' },
];

function OrionMark({ size = 72, spin = false }) {
  // own gradient id: a shared one breaks when the first mark is hidden (phones hide the brand panel)
  const grad = `orion-${useId().replace(/:/g, '')}`;
  return (
    <svg className={s.mark} data-spin={spin ? 'true' : undefined} viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
      <defs>
        <linearGradient id={grad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffb347" />
          <stop offset="1" stopColor="#ff6b00" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="12.5" fill="none" stroke={`url(#${grad})`} strokeWidth="3.4" />
      <g className={s.ring}>
        <path d="M6.5 33.5c-2.6-3.4 6.4-10.9 17.6-15.7 10.6-4.6 19-5.6 17.6-1.9" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M41.7 15.9c1.5 3.6-7.4 10.9-18.2 15.3C13 35.4 6 35.7 6.5 33.5" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" opacity="0.9" />
      </g>
    </svg>
  );
}

function Wordmark() {
  return (
    <div className={s.wordmark}>
      <OrionMark size={30} />
      <span>ORION</span>
    </div>
  );
}

// ── 1. splash ─────────────────────────────────────────────────────────────
function Splash({ line }) {
  return (
    <div className={s.splash} role="status" aria-live="polite">
      <div className={s.halo} aria-hidden="true" />
      <OrionMark size={96} spin />
      <h1 className={s.splashName}>ORION</h1>
      <p className={s.splashTag}>Customer operations · by AakaarIO</p>
      <span className={s.bar} aria-hidden="true" />
      <p className={s.splashLine}>{line}</p>
    </div>
  );
}

function Unavailable({ message, onRetry }) {
  return (
    <div className={s.splash}>
      <div className={s.halo} aria-hidden="true" />
      <OrionMark size={72} />
      <h1 className={s.unavailTitle}>ORION isn’t available right now</h1>
      <p className={s.unavailCopy} role="alert">
        {message}
      </p>
      <div className={s.row}>
        <button type="button" className={s.primary} onClick={onRetry}>
          <RotateCcw size={15} aria-hidden="true" /> Try again
        </button>
        <Link href="/prompt-entry" className={s.ghost}>
          Back to AakaarIO
        </Link>
      </div>
    </div>
  );
}

// ── 2. sign in ────────────────────────────────────────────────────────────
function Shares({ st }) {
  const ws = st.workspace || {};
  const rows = [
    { Icon: UserRound, label: 'Profile', value: `${st.account.name} · ${st.account.email}` },
    { Icon: CreditCard, label: 'Plan', value: st.entitled ? `${st.planName} → ${ORION_PLAN[st.orionPlan] || 'ORION'}` : st.planName },
    { Icon: Boxes, label: 'Your apps', value: `${plural(ws.live_apps || 0, 'live app')} · ${plural(ws.monitored_projects || 0, 'monitored project')}` },
  ];
  return (
    <div className={s.shares}>
      <p className={s.sharesTitle}>ORION will use from AakaarIO</p>
      <ul>
        {rows.map(({ Icon, label, value }) => (
          <li key={label}>
            <Icon size={15} aria-hidden="true" />
            <span className={s.shareLabel}>{label}</span>
            <span className={s.shareValue}>{value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SignIn({ st, notice, onContinue, onSwitch, onRecheck, busy }) {
  const signedOut = !st;
  const first = st?.account?.name?.split(/\s+/)[0] || 'there';
  return (
    <div className={s.card}>
      <Wordmark />
      <h1 className={s.title}>
        Sign in to <span>ORION</span>
      </h1>
      <p className={s.subtitle}>Use your AakaarIO account — no new password, nothing to set up.</p>

      {signedOut ? (
        <>
          <div className={s.notice}>
            <LockKeyhole size={15} aria-hidden="true" />
            <span>You’re not signed in to AakaarIO on this browser.</span>
          </div>
          <Link href={`/login?next=${encodeURIComponent(CRM_PATH)}`} className={s.primary}>
            Continue with AakaarIO <ArrowRight size={16} aria-hidden="true" />
          </Link>
          <p className={s.alt}>
            New to AakaarIO? <Link href={`/signup?next=${encodeURIComponent(CRM_PATH)}`}>Create an account</Link>
          </p>
        </>
      ) : (
        <>
          <div className={s.account}>
            <span className={s.avatar} aria-hidden="true">
              {first.charAt(0).toUpperCase()}
            </span>
            <span className={s.who}>
              <b>{st.account.name}</b>
              <small>{st.account.email}</small>
            </span>
            <span className={s.badge} data-tone={st.entitled ? 'on' : undefined}>
              {st.planName}
            </span>
          </div>

          <Shares st={st} />

          {notice}

          {st.entitled && st.configured && st.online && (
            <button type="button" className={s.primary} onClick={onContinue} disabled={busy}>
              Continue as {first} <ArrowRight size={16} aria-hidden="true" />
            </button>
          )}
          {!st.entitled && (
            <Link href="/pricing" className={s.primary}>
              See plans with ORION <ArrowRight size={16} aria-hidden="true" />
            </Link>
          )}
          {st.entitled && !(st.configured && st.online) && (
            <button type="button" className={s.primary} onClick={onRecheck} disabled={busy}>
              <RotateCcw size={15} aria-hidden="true" /> Check again
            </button>
          )}
          <button type="button" className={s.link} onClick={onSwitch}>
            Not you? Use a different account
          </button>
        </>
      )}

      <p className={s.fine}>
        <ShieldCheck size={13} aria-hidden="true" />
        Secure hand-off: a sign-in link that works once, for 60 seconds. ORION receives counts, never your app code or data.
      </p>
    </div>
  );
}

// ── 3. set up ─────────────────────────────────────────────────────────────
function Setup({ steps, failed, onRetry, onBack }) {
  const done = steps.filter((x) => x.state === 'done').length;
  return (
    <div className={s.card} aria-live="polite">
      <Wordmark />
      <h1 className={s.title}>
        Setting up your <span>workspace</span>
      </h1>
      <p className={s.subtitle}>Bringing your AakaarIO account into ORION.</p>
      <div className={s.progress} role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done}>
        <span style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ol className={s.steps}>
        {steps.map((x) => (
          <li key={x.id} data-state={x.state}>
            <span className={s.stepIcon} aria-hidden="true">
              {x.state === 'done' ? <Check size={13} strokeWidth={3} /> : x.state === 'active' ? <Loader2 size={14} className={s.spin} /> : x.state === 'failed' ? <AlertCircle size={14} /> : null}
            </span>
            <span className={s.stepText}>
              <b>{x.label}</b>
              {x.detail && <small>{x.detail}</small>}
            </span>
          </li>
        ))}
      </ol>
      {failed && (
        <>
          <p className={s.error} role="alert">
            <AlertCircle size={14} aria-hidden="true" />
            {failed}
          </p>
          <div className={s.row}>
            <button type="button" className={s.primary} onClick={onRetry}>
              <RotateCcw size={15} aria-hidden="true" /> Try again
            </button>
            <button type="button" className={s.ghost} onClick={onBack}>
              Back
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function stepsFor(st) {
  const ws = st.workspace || {};
  return [
    { id: 'account', label: 'Verifying your AakaarIO account', detail: st.account.email, state: 'pending' },
    { id: 'plan', label: 'Applying your plan', detail: `${st.planName} → ${ORION_PLAN[st.orionPlan] || 'ORION'}`, state: 'pending' },
    { id: 'data', label: 'Bringing in your data', detail: `${plural(ws.live_apps || 0, 'live app')} · ${plural(ws.monitored_projects || 0, 'monitored project')}`, state: 'pending' },
    { id: 'open', label: 'Opening your workspace', detail: 'Signing you in to ORION', state: 'pending' },
  ];
}

export default function OrionLauncher() {
  // boot · unavailable · signin · setup
  const [phase, setPhase] = useState('boot');
  const [line, setLine] = useState('Starting ORION…');
  const [st, setSt] = useState(null); // /status, null when signed out
  const [notice, setNotice] = useState(null);
  const [problem, setProblem] = useState('');
  const [steps, setSteps] = useState([]);
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const run = useRef(0); // the latest boot / setup; older ones stop quietly
  // Arrived through the header's Orion warp: it already played the intro, so
  // no splash — just the starry background until the sign-in card rises.
  const [warp, setWarp] = useState(false);
  const warped = useRef(false);
  useIsoLayoutEffect(() => {
    try {
      if (sessionStorage.getItem(WARP_KEY) !== '1') return; // (dev's second run finds it gone)
      sessionStorage.removeItem(WARP_KEY);
    } catch {
      return; // storage blocked
    }
    warped.current = true;
    setWarp(true);
  }, []);
  const router = useRouter();

  const noticeFor = (data) =>
    !data.entitled ? (
      <div className={s.notice} data-tone="warn">
        <AlertCircle size={15} aria-hidden="true" />
        <span>ORION CRM isn’t on your {data.planName} plan. It’s included in Max, Enterprise and Ecosystem — Max can be bought on the pricing page.</span>
      </div>
    ) : !data.configured ? (
      <div className={s.notice} data-tone="warn">
        <AlertCircle size={15} aria-hidden="true" />
        <span>Your plan includes ORION, but this server isn’t linked to it yet. Ask your administrator to connect it, then check again.</span>
      </div>
    ) : !data.online ? (
      <div className={s.notice} data-tone="warn">
        <AlertCircle size={15} aria-hidden="true" />
        <span>
          ORION’s CRM app isn’t running right now{data.crmUrl ? ` (${data.crmUrl})` : ''}. Start it, then check again.
        </span>
      </div>
    ) : null;

  const boot = useCallback(async ({ splash = true } = {}) => {
    const id = ++run.current;
    if (splash) {
      setPhase('boot');
      setLine('Starting ORION…');
    }
    let token = null;
    try {
      token = localStorage.getItem('authToken');
    } catch {
      /* storage blocked */
    }
    const lineT = setTimeout(() => run.current === id && setLine('Connecting to your AakaarIO account…'), 600);
    try {
      const [data] = await Promise.all([token ? orionApi.status() : Promise.resolve(null), wait(!splash ? 300 : warped.current ? 0 : SPLASH_MIN)]);
      if (run.current !== id) return;
      setSt(data);
      setNotice(data ? noticeFor(data) : null);
      setPhase('signin');
    } catch (e) {
      if (run.current !== id) return;
      if (e.status === 401) {
        setSt(null);
        setPhase('signin');
      } else {
        setProblem(e.message);
        setPhase('unavailable');
      }
    } finally {
      clearTimeout(lineT);
      // only the first boot follows the warp; a retry shows the splash again
      warped.current = false;
      setWarp(false);
    }
  }, []);

  // After mount (localStorage). A cancelled timer, not a run-once flag, so
  // React's dev double-run still boots exactly once.
  useEffect(() => {
    const t = setTimeout(() => boot(), 0);
    return () => clearTimeout(t);
  }, [boot]);

  const recheck = async () => {
    setBusy(true);
    await boot({ splash: false });
    setBusy(false);
  };

  const switchAccount = () => {
    try {
      localStorage.removeItem('authToken');
    } catch {
      /* storage blocked */
    }
    router.push(`/login?next=${encodeURIComponent(CRM_PATH)}`);
  };

  const setup = async () => {
    const id = ++run.current;
    const plan = stepsFor(st);
    setSteps(plan);
    setFailed('');
    setPhase('setup');
    const mark = (i, state, detail) => run.current === id && setSteps((cur) => cur.map((x, j) => (j === i ? { ...x, state, ...(detail ? { detail } : {}) } : x)));
    try {
      // 1–3: re-read the account so the plan and data are current, not what the sign-in screen showed
      mark(0, 'active');
      const [fresh] = await Promise.all([orionApi.status(), wait(STEP_MIN)]);
      if (run.current !== id) return;
      if (!fresh.available) {
        setSt(fresh);
        setNotice(noticeFor(fresh));
        setPhase('signin');
        return;
      }
      const next = stepsFor(fresh);
      mark(0, 'done', next[0].detail);
      mark(1, 'active', next[1].detail);
      await wait(STEP_MIN);
      mark(1, 'done');
      mark(2, 'active', next[2].detail);
      await wait(STEP_MIN);
      mark(2, 'done');
      // 4: the one-time sign-in link, then into ORION
      mark(3, 'active');
      const [{ redirect }] = await Promise.all([orionApi.signIn(), wait(STEP_MIN)]);
      if (run.current !== id) return;
      mark(3, 'done', 'Redirecting…');
      await wait(250);
      window.location.assign(redirect);
    } catch (e) {
      if (run.current !== id) return;
      if (e.status === 401) {
        setSt(null);
        setPhase('signin');
        return;
      }
      if (e.status === 402 || e.status === 503) {
        await boot({ splash: false });
        return;
      }
      setSteps((cur) => cur.map((x) => (x.state === 'active' ? { ...x, state: 'failed' } : x)));
      setFailed(e.message);
    }
  };

  return (
    <div className={s.page} data-phase={phase}>
      <div className={s.sky} aria-hidden="true" />
      <header className={s.top}>
        <Link href="/prompt-entry" className={s.back}>
          <ArrowLeft size={15} aria-hidden="true" /> AakaarIO
        </Link>
      </header>

      {phase === 'boot' && !warp && <Splash line={line} />}
      {phase === 'unavailable' && <Unavailable message={problem} onRetry={() => boot()} />}

      {(phase === 'signin' || phase === 'setup') && (
        <main className={s.layout}>
          <section className={s.brand} aria-label="About ORION">
            <OrionMark size={56} />
            <h2>
              Everything after launch, <span>in one place.</span>
            </h2>
            <p>ORION is the CRM for the apps you build with AakaarIO — your customers, your team and your apps’ health together.</p>
            <ul>
              {FEATURES.map(({ Icon, title, copy }) => (
                <li key={title}>
                  <span className={s.featIcon} aria-hidden="true">
                    <Icon size={16} />
                  </span>
                  <span>
                    <b>{title}</b>
                    {copy}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {phase === 'signin' ? (
            <SignIn st={st} notice={notice} onContinue={setup} onSwitch={switchAccount} onRecheck={recheck} busy={busy} />
          ) : (
            <Setup steps={steps} failed={failed} onRetry={setup} onBack={() => boot({ splash: false })} />
          )}
        </main>
      )}
    </div>
  );
}
