'use client';

/**
 * /workspace/crm — ORION, AakaarIO's CRM. Opened by the planet orb in the header.
 *
 *   1. splash   ORION's mark while we ask the API who's signing in and what the plan includes
 *   2. sign in  "Continue as …" with the AakaarIO account — and exactly what ORION will receive
 *               (signed out: continue with AakaarIO; no ORION yet, or its year ended: get it;
 *               bridge not configured: said plainly)
 *   3. set up   verify the account → apply the plan → bring in the AakaarIO data →
 *               open the workspace (a one-time, 60-second sign-in link to the CRM)
 *
 * The CRM itself is a separate app (ORION_WEB_URL on the API). lib/orion.js talks
 * to API-Server/app/api/orion.py; nothing here is stored in the browser.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowLeft, ArrowRight, BarChart3, Boxes, Check, CreditCard, Eye, EyeOff, HeartPulse, Loader2, Lock, Mail, RotateCcw, ShieldCheck, UserRound, Users, Workflow } from 'lucide-react';
import { setNext } from '@/lib/authReturn';
import { CRM_PATH, JOIN_KEY, ORION_PLAN_PATH, WARP_KEY, aakaarioAccount, orionApi } from '@/lib/orion';
import { EMAIL_RE, passwordProblem, strength, strengthLabel, strengthTone } from '@/lib/password';
import s from './crm.module.css';
import { useSingleFlight } from '@/lib/singleFlight';
import { friendlyError } from '@/lib/friendlyError';

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;
const SPLASH_MIN = 1500; // ms — long enough to read, short enough not to wait on
const STEP_MIN = 650; // ms per setup step, so each one can be followed
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ORION_PLAN = { orion_pro: 'ORION Pro', orion_basic: 'ORION Basic' };
const day = (iso) => new Date(`${iso}Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
// ORION bought on its own has an end date; otherwise ORION comes with the AakaarIO plan.
const planLine = (st) => {
  const orion = ORION_PLAN[st.orionPlan] || 'ORION';
  return st.orionUntil ? `${orion} · paid until ${day(st.orionUntil)}` : `${st.planName} → ${orion}`;
};
const isJoining = () => {
  try {
    return sessionStorage.getItem(JOIN_KEY) === '1';
  } catch {
    return false;
  }
};
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const FEATURES = [
  { Icon: Users, title: 'Customers & deals', copy: 'Leads, contacts and pipelines for the apps you launch.' },
  { Icon: HeartPulse, title: 'App health', copy: 'Maintenance alerts from AakaarIO become tasks for your team.' },
  { Icon: Workflow, title: 'Automations', copy: 'Workflows and connectors — Slack, Gmail, GitHub and more.' },
  { Icon: BarChart3, title: 'Nova AI insights', copy: 'Ask questions about your customers in plain words.' },
];

// ORION brand artwork (public/orion/: the mark, and the logo with its tagline).
function OrionMark({ size = 72 }) {
  const src = size > 96 ? '/orion/orion-mark-512.webp' : '/orion/orion-mark-192.webp';
  return <img className={s.mark} src={src} alt="" width={size} height={size} decoding="async" draggable={false} />;
}

function OrionLogo({ width, className, label = false }) {
  return (
    <img
      className={`${s.logo} ${className || ''}`}
      src="/orion/orion-logo.webp"
      alt={label ? 'ORION — Ask more from CRM.' : ''}
      width={width}
      height={Math.round((width * 487) / 1400)}
      decoding="async"
      draggable={false}
    />
  );
}

function Wordmark() {
  return (
    <div className={s.wordmark}>
      <OrionLogo width={176} label />
    </div>
  );
}

// ── 1. splash ─────────────────────────────────────────────────────────────
function Splash({ line }) {
  return (
    <div className={s.splash} role="status" aria-live="polite">
      <div className={s.halo} aria-hidden="true" />
      <div className={s.splashLogo}>
        <OrionLogo width={520} label />
      </div>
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
      <OrionMark size={96} />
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
    { Icon: CreditCard, label: 'Plan', value: st.entitled ? planLine(st) : st.planName },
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

// Same Google mark as the AakaarIO sign-in page.
function GoogleG() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

function Field({ id, label, Icon, invalid, children }) {
  return (
    <div className={s.group}>
      <label htmlFor={id}>{label}</label>
      <div className={s.field} data-invalid={invalid ? 'true' : undefined}>
        <Icon size={15} aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}

function Secret({ id, label, value, onChange, invalid, autoComplete, placeholder }) {
  const [show, setShow] = useState(false);
  return (
    <Field id={id} label={label} Icon={Lock} invalid={invalid}>
      <input id={id} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} placeholder={placeholder} aria-invalid={invalid || undefined} />
      <button type="button" className={s.eye} onClick={() => setShow((v) => !v)} aria-label={show ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}>
        {show ? <Eye size={14} /> : <EyeOff size={14} />}
      </button>
    </Field>
  );
}

// Sign in to — or create — the AakaarIO account without leaving ORION
// (same API calls and password rules as /login and /signup).
function AccountForm({ onSignedIn }) {
  const [mode, setMode] = useState('signin'); // signin · create
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [agree, setAgree] = useState(false);
  const [askCode, setAskCode] = useState(false); // two-step verification is on for this account
  const [totp, setTotp] = useState('');
  const [bad, setBad] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const formRef = useRef(null);
  const creating = mode === 'create';
  const n = strength(password);

  const pick = (m) => {
    setMode(m);
    setAskCode(false);
    setBad([]);
    setError('');
    setTimeout(() => formRef.current?.querySelector('input:not([type=checkbox])')?.focus(), 30);
  };
  const edit = (f, set) => (v) => {
    set(v);
    if (bad.includes(f)) setBad(bad.filter((x) => x !== f));
    if (error) setError('');
  };

  const single = useSingleFlight();
  const submit = async (e) => {
    e.preventDefault();
    const miss = [];
    if (creating && !name.trim()) miss.push('name');
    if (!EMAIL_RE.test(email.trim())) miss.push('email');
    if (creating ? passwordProblem(password) : !password) miss.push('password');
    if (creating && (!confirm || confirm !== password)) miss.push('confirm');
    if (creating && !agree) miss.push('agree');
    if (miss.length) {
      setBad(miss);
      const first = miss[0];
      setError(
        first === 'name' ? 'Enter your full name.'
          : first === 'email' ? 'Enter a valid email address.'
            : first === 'password' ? (creating ? passwordProblem(password) : 'Enter your password.')
              : first === 'confirm' ? 'The two passwords don’t match.'
                : 'Please accept the Terms of Service and Privacy Policy.',
      );
      return;
    }
    setBusy(true);
    try {
      if (creating) await aakaarioAccount.signUp(name.trim(), email.trim(), password);
      else await aakaarioAccount.signIn(email.trim(), password, askCode ? totp : undefined);
      await onSignedIn();
    } catch (err) {
      if (err.code === 'TOTP_REQUIRED') {
        setAskCode(true);
        setTimeout(() => formRef.current?.querySelector('#orion-totp')?.focus(), 30);
      } else {
        setError(friendlyError(err));
      }
      setTotp('');
      setBusy(false);
    }
  };

  const google = aakaarioAccount.googleUrl();
  const withGoogle = () => {
    setNext(CRM_PATH); // the Google round-trip comes back to ORION
    window.location.assign(google);
  };

  return (
    <form ref={formRef} className={s.form} onSubmit={(e) => single(submit, e)} noValidate aria-busy={busy || undefined}>
      <div className={s.tabs} role="tablist" aria-label="AakaarIO account">
        {[
          ['signin', 'Sign in'],
          ['create', 'Create account'],
        ].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={mode === id} className={s.tab} onClick={() => pick(id)}>
            {label}
          </button>
        ))}
      </div>

      {google && (
        <>
          <button type="button" className={s.google} onClick={withGoogle} disabled={busy}>
            <GoogleG /> Continue with Google
          </button>
          <div className={s.divider}>or</div>
        </>
      )}

      {creating && (
        <Field id="orion-name" label="Full name" Icon={UserRound} invalid={bad.includes('name')}>
          <input id="orion-name" value={name} onChange={(e) => edit('name', setName)(e.target.value)} autoComplete="name" placeholder="Ada Lovelace" aria-invalid={bad.includes('name') || undefined} />
        </Field>
      )}
      <Field id="orion-email" label="Email" Icon={Mail} invalid={bad.includes('email')}>
        <input id="orion-email" type="email" value={email} onChange={(e) => edit('email', setEmail)(e.target.value)} autoComplete="email" placeholder="you@example.com" aria-invalid={bad.includes('email') || undefined} />
      </Field>
      {creating ? (
        <>
          <div className={s.pair}>
            <Secret id="orion-password" label="Password" value={password} onChange={edit('password', setPassword)} invalid={bad.includes('password')} autoComplete="new-password" placeholder="Create a password" />
            <Secret id="orion-confirm" label="Confirm password" value={confirm} onChange={edit('confirm', setConfirm)} invalid={bad.includes('confirm')} autoComplete="new-password" placeholder="Repeat it" />
          </div>
          {password && (
            <div className={s.meter} aria-live="polite">
              <div aria-hidden="true">
                {[1, 2, 3, 4, 5].map((i) => (
                  <span key={i} data-on={i <= n ? strengthTone(n) : undefined} />
                ))}
              </div>
              <small>{strengthLabel(n)}</small>
            </div>
          )}
          <label className={s.terms} data-invalid={bad.includes('agree') ? 'true' : undefined}>
            <input type="checkbox" checked={agree} onChange={(e) => edit('agree', setAgree)(e.target.checked)} />
            <span>
                  I agree to the{' '}
                  <a href="/terms" target="_blank" rel="noopener" style={{ color: 'inherit', textDecoration: 'underline', textUnderlineOffset: 3 }}>
                    Terms of Service
                  </a>{' '}
                  and{' '}
                  <a href="/privacy" target="_blank" rel="noopener" style={{ color: 'inherit', textDecoration: 'underline', textUnderlineOffset: 3 }}>
                    Privacy Policy
                  </a>
                  .
                </span>
          </label>
        </>
      ) : (
        <Secret id="orion-password" label="Password" value={password} onChange={edit('password', setPassword)} invalid={bad.includes('password')} autoComplete="current-password" placeholder="Your AakaarIO password" />
      )}
      {askCode && (
        <Field id="orion-totp" label="Code from your authenticator app" Icon={ShieldCheck}>
          <input id="orion-totp" inputMode="numeric" autoComplete="one-time-code" value={totp} onChange={(e) => edit('totp', setTotp)(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="123456" />
        </Field>
      )}

      {error && (
        <p className={s.error} role="alert">
          <AlertCircle size={14} aria-hidden="true" />
          {error}
        </p>
      )}

      <button type="submit" className={s.primary} disabled={busy}>
        {busy && <Loader2 size={16} className={s.spin} aria-hidden="true" />}
        {busy ? (creating ? 'Creating your account…' : 'Signing in…') : creating ? 'Create account & continue' : 'Sign in & continue'}
        {!busy && <ArrowRight size={16} aria-hidden="true" />}
      </button>
      <p className={s.alt}>
        {creating ? (
          <>
            Already have an account?{' '}
            <button type="button" className={s.inline} onClick={() => pick('signin')}>
              Sign in
            </button>
          </>
        ) : (
          <>
            New to AakaarIO?{' '}
            <button type="button" className={s.inline} onClick={() => pick('create')}>
              Create an account
            </button>
            <span aria-hidden="true"> · </span>
            <Link href="/settings#password">Forgot password?</Link>
          </>
        )}
      </p>
    </form>
  );
}

function SignIn({ st, notice, joining, onContinue, onJoin, onSwitch, onRecheck, onSignedIn, busy }) {
  const signedOut = !st;
  const first = st?.account?.name?.split(/\s+/)[0] || 'there';
  return (
    <div className={s.card}>
      <Wordmark />
      <h1 className={s.title}>
        Sign in to <span>ORION</span>
      </h1>
      <p className={s.subtitle}>
        {joining ? 'Sign in with the email address you were invited on to join your company.' : signedOut ? 'With your AakaarIO account — one account for building and for your customers.' : 'Use your AakaarIO account — no new password, nothing to set up.'}
      </p>

      {signedOut ? (
        <AccountForm onSignedIn={onSignedIn} />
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
          {!st.entitled && joining && (
            <button type="button" className={s.primary} onClick={onJoin} disabled={busy}>
              {busy && <Loader2 size={16} className={s.spin} aria-hidden="true" />}
              Join as {first} <ArrowRight size={16} aria-hidden="true" />
            </button>
          )}
          {!st.entitled && !joining && (
            <>
              <Link href={ORION_PLAN_PATH} className={s.primary}>
                {st.orionEnded ? 'Renew ORION' : 'Get ORION'} <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <button type="button" className={s.link} onClick={onJoin} disabled={busy}>
                <Users size={14} aria-hidden="true" /> My company already uses ORION
              </button>
            </>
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
    { id: 'plan', label: 'Applying your plan', detail: planLine(st), state: 'pending' },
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
  const fitBox = useRef(null);
  const fitInner = useRef(null);
  const [fit, setFit] = useState(1);

  // No page scroll: when the content is taller than the window (the create-
  // account form on a short screen), it's scaled down to fit instead.
  useLayoutEffect(() => {
    const box = fitBox.current;
    const inner = fitInner.current;
    if (!box || !inner) return undefined;
    const measure = () => {
      const room = box.clientHeight;
      const need = inner.offsetHeight;
      setFit(need > room && need > 0 ? Math.max(0.6, room / need) : 1);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    ro.observe(inner);
    return () => ro.disconnect();
  }, [phase]);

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

  // Came from an ORION invitation. Remembered for this tab, because Google
  // sign-in leaves the page and comes back without the query string.
  const [joining, setJoining] = useState(false);
  useIsoLayoutEffect(() => {
    try {
      if (new URLSearchParams(window.location.search).get('join') === '1') sessionStorage.setItem(JOIN_KEY, '1');
      if (sessionStorage.getItem(JOIN_KEY) === '1') setJoining(true);
    } catch {
      /* storage blocked */
    }
  }, []);

  // Into ORION as a member of someone's company: ORION checks the invitation
  // or the existing membership, so no plan is needed here.
  const join = async () => {
    setBusy(true);
    try {
      const { redirect } = await orionApi.signIn({ member: true });
      try {
        sessionStorage.removeItem(JOIN_KEY);
      } catch {
        /* storage blocked */
      }
      window.location.assign(redirect);
    } catch (e) {
      setBusy(false);
      if (e.status === 401) {
        setSt(null);
        return;
      }
      setNotice(
        <div className={s.notice} data-tone="warn">
          <AlertCircle size={15} aria-hidden="true" />
          <span>{e.message}</span>
        </div>,
      );
    }
  };

  const noticeFor = (data) =>
    isJoining() && !data.entitled ? null : !data.entitled ? (
      <div className={s.notice} data-tone="warn">
        <AlertCircle size={15} aria-hidden="true" />
        <span>
          {data.orionEnded
            ? `${data.orionEnded.name} ended on ${day(data.orionEnded.ended)}. Renew it to open ORION again.`
            : 'You don’t have ORION yet. Basic is ₹800 a month or ₹8,000 a year, and Pro is ₹1,800 a month or ₹18,000 a year, for your whole company with GST included.'}
        </span>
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
        setProblem(friendlyError(e));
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

  // "Not you?" — sign out of AakaarIO here and show the account form in place
  const switchAccount = () => {
    try {
      localStorage.removeItem('authToken');
    } catch {
      /* storage blocked */
    }
    run.current += 1;
    setSt(null);
    setNotice(null);
  };

  // Just signed in (or created the account) inside ORION: read the account,
  // and when ORION is ready go straight on to setting up the workspace.
  const signedIn = async () => {
    const data = await orionApi.status();
    setSt(data);
    setNotice(noticeFor(data));
    if (data.available) setup(data);
    else if (isJoining()) join();
  };

  const setup = async (from = st) => {
    const id = ++run.current;
    const plan = stepsFor(from);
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
      setFailed(friendlyError(e));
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
        <main ref={fitBox} className={s.fitBox}>
          <div ref={fitInner} className={s.layout} style={fit < 1 ? { transform: `scale(${fit})` } : undefined}>
          <section className={s.brand} aria-label="About ORION">
            <OrionMark size={76} />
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
            <SignIn st={st} notice={notice} joining={joining} onContinue={() => setup()} onJoin={join} onSwitch={switchAccount} onRecheck={recheck} onSignedIn={signedIn} busy={busy} />
          ) : (
            <Setup steps={steps} failed={failed} onRetry={() => setup()} onBack={() => boot({ splash: false })} />
          )}
          </div>
        </main>
      )}
    </div>
  );
}
