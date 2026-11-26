'use client';

/**
 * Settings → Password
 *
 *   signed in   change it with the current password — or, if that's
 *               forgotten, have a code emailed to the account and set a new one
 *   signed out  reset by email: email → 6-digit code → new password, then sign in
 *
 * The rules match sign-up and are enforced on the server too
 * (API-Server/app/core/password_reset.py, client: lib/password.js).
 * A code is emailed whether or not the account exists — the answer is the same.
 */

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowLeft, CheckCircle2, Eye, EyeOff, KeyRound, Mail } from 'lucide-react';
import { EMAIL_RE, POLICY, POLICY_TEXT, passwordApi, strength, strengthLabel, strengthTone } from '@/lib/password';
import p from './password.module.css';
import s from './settings.module.css';
import { friendlyError } from '@/lib/friendlyError';

function Field({ id, label, type = 'text', value, onChange, invalid, inputRef, hint, children, ...rest }) {
  return (
    <div className={p.group}>
      <label htmlFor={id}>{label}</label>
      <div className={p.field} data-invalid={invalid ? 'true' : undefined}>
        <input id={id} ref={inputRef} type={type} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid || undefined} {...rest} />
        {children}
      </div>
      {hint && <small>{hint}</small>}
    </div>
  );
}

function Secret({ id, label, value, onChange, invalid, inputRef, autoComplete, placeholder, hint }) {
  const [show, setShow] = useState(false);
  return (
    <Field id={id} label={label} type={show ? 'text' : 'password'} value={value} onChange={onChange} invalid={invalid} inputRef={inputRef} autoComplete={autoComplete} placeholder={placeholder} hint={hint}>
      <button type="button" className={p.eye} onClick={() => setShow((v) => !v)} aria-label={show ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}>
        {show ? <Eye size={14} /> : <EyeOff size={14} />}
      </button>
    </Field>
  );
}

function NewPassword({ password, setPassword, confirm, setConfirm, invalid, clear, firstRef }) {
  const n = strength(password);
  return (
    <>
      <Secret id="pw-new" label="New password" value={password} onChange={(v) => { setPassword(v); clear('password'); }} invalid={invalid.includes('password')}
              inputRef={firstRef} autoComplete="new-password" placeholder="Create a new password" hint={POLICY_TEXT} />
      {password && (
        <div className={p.meter} aria-live="polite">
          <div aria-hidden="true">
            {[1, 2, 3, 4, 5].map((i) => <span key={i} data-on={i <= n ? strengthTone(n) : undefined} />)}
          </div>
          <span>{strengthLabel(n)}</span>
        </div>
      )}
      <Secret id="pw-confirm" label="Confirm new password" value={confirm} onChange={(v) => { setConfirm(v); clear('confirm'); }} invalid={invalid.includes('confirm')}
              autoComplete="new-password" placeholder="Repeat the new password" />
    </>
  );
}

export default function PasswordCard({ account }) {
  const signedIn = !!account;
  // change (signed in) · email → code → password → done (reset)
  const [step, setStep] = useState(signedIn ? 'change' : 'email');
  const [email, setEmail] = useState(account?.email || '');
  const [code, setCode] = useState('');
  const [token, setToken] = useState('');
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [invalid, setInvalid] = useState([]);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [resendIn, setResendIn] = useState(0);
  const firstRef = useRef(null);

  // focus the step's first field (not on first paint — the page shouldn't jump here)
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) {
      moved.current = true;
      return undefined;
    }
    const t = setTimeout(() => firstRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, [step]);

  // resend countdown from a deadline (busy pages delay timers)
  useEffect(() => {
    if (!resendAt) return undefined;
    const tick = () => {
      const left = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000));
      setResendIn(left);
      if (!left) setResendAt(0);
    };
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 500);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [resendAt]);

  const clear = (f) => {
    if (invalid.includes(f)) setInvalid(invalid.filter((x) => x !== f));
    if (error) setError('');
  };
  const fail = (msg, fields = []) => {
    setError(msg);
    setInvalid(fields);
  };
  const inFlight = useRef(false); // repeat clicks while a request is out are ignored
  const run = async (fn) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      fail(friendlyError(err, 'That didn’t work. Please try again.'), err.fields || []);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const go = (next) => {
    setError('');
    setInvalid([]);
    setStep(next);
  };

  const sendCode = (e) => {
    e?.preventDefault();
    setInfo('');
    const to = (signedIn ? account.email : email).trim();
    if (!EMAIL_RE.test(to)) return fail('Enter the email you signed up with.', ['email']);
    return run(async () => {
      const r = await passwordApi.forgot(to);
      setEmail(to);
      setInfo(signedIn ? `We’ve emailed a 6-digit code to ${to}. It expires in 10 minutes.` : r.message);
      setResendAt(Date.now() + (r.resend_after || 60) * 1000);
      setResendIn(r.resend_after || 60);
      setCode('');
      go('code');
    });
  };

  const checkCode = (e) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) return fail('Enter the 6-digit code from the email.', ['code']);
    return run(async () => {
      try {
        const r = await passwordApi.verify(email, code);
        setToken(r.reset_token);
        setInfo('');
        go('password');
      } catch (err) {
        if (err.code === 'TOO_MANY_ATTEMPTS' || err.code === 'INVALID_CODE') setCode('');
        throw Object.assign(err, { fields: ['code'] });
      }
    });
  };

  const save = (e) => {
    e.preventDefault();
    const bad = [];
    if (step === 'change' && !current) bad.push('current');
    if (!POLICY.test(password)) bad.push('password');
    if (!confirm || confirm !== password) bad.push('confirm');
    if (bad.length) return fail(bad.includes('current') ? 'Enter your current password.' : bad.includes('password') ? POLICY_TEXT : 'The two passwords don’t match.', bad);
    return run(async () => {
      try {
        if (step === 'change') await passwordApi.change(current, password);
        else await passwordApi.reset(token, password);
        setCurrent('');
        setPassword('');
        setConfirm('');
        go('done');
      } catch (err) {
        if (err.code === 'INVALID_TOKEN') {
          setToken('');
          go(signedIn ? 'change' : 'email');
        }
        throw Object.assign(err, { fields: err.code === 'WRONG_PASSWORD' ? ['current'] : ['WEAK_PASSWORD', 'SAME_PASSWORD'].includes(err.code) ? ['password'] : [] });
      }
    });
  };

  const restart = () => {
    setCode('');
    setToken('');
    setInfo('');
    go(signedIn ? 'change' : 'email');
  };

  const errorBox = error && (
    <p className={p.error} role="alert">
      <AlertCircle size={14} aria-hidden="true" />
      {error}
    </p>
  );

  if (step === 'done') {
    return (
      <div className={p.panel}>
        <p className={p.success} role="status">
          <CheckCircle2 size={15} aria-hidden="true" />
          {signedIn ? 'Your password has been changed. Use it the next time you sign in.' : 'Your password has been changed. Your old password no longer works.'}
        </p>
        <div className={p.actions}>
          {signedIn ? (
            <button type="button" className={s.btn} onClick={restart}>
              Done
            </button>
          ) : (
            <Link href={`/login?reset=1&email=${encodeURIComponent(email.trim())}`} className={p.primary}>
              Sign in
            </Link>
          )}
        </div>
      </div>
    );
  }

  return (
    <form className={p.panel} onSubmit={step === 'email' ? sendCode : step === 'code' ? checkCode : save} noValidate aria-busy={busy || undefined}>
      {!signedIn && (
        <ol className={p.steps} aria-label={`Step ${{ email: 1, code: 2, password: 3 }[step]} of 3`}>
          {['Email', 'Code', 'New password'].map((x, i) => (
            <li key={x} data-state={i < { email: 0, code: 1, password: 2 }[step] ? 'done' : i === { email: 0, code: 1, password: 2 }[step] ? 'current' : undefined}>
              {x}
            </li>
          ))}
        </ol>
      )}

      {step === 'change' && (
        <>
          <Secret id="pw-current" label="Current password" value={current} onChange={(v) => { setCurrent(v); clear('current'); }} invalid={invalid.includes('current')}
                  inputRef={firstRef} autoComplete="current-password" placeholder="Your current password" />
          <NewPassword password={password} setPassword={setPassword} confirm={confirm} setConfirm={setConfirm} invalid={invalid} clear={clear} />
          {errorBox}
          <div className={p.actions}>
            <button type="submit" className={p.primary} disabled={busy}>
              {busy ? 'Saving…' : 'Change password'}
            </button>
            <button type="button" className={p.link} onClick={sendCode} disabled={busy}>
              <Mail size={12} aria-hidden="true" /> Forgot it? Email me a code
            </button>
          </div>
        </>
      )}

      {step === 'email' && (
        <>
          <p className={p.lead}>Enter your account email and we’ll send you a 6-digit code.</p>
          <Field id="pw-email" label="Email" type="email" value={email} onChange={(v) => { setEmail(v); clear('email'); }} invalid={invalid.includes('email')}
                 inputRef={firstRef} autoComplete="email" placeholder="you@example.com" />
          {errorBox}
          <div className={p.actions}>
            <button type="submit" className={p.primary} disabled={busy}>
              {busy ? 'Sending…' : 'Send code'}
            </button>
            <Link href="/login" className={p.link}>
              Back to sign in
            </Link>
          </div>
        </>
      )}

      {step === 'code' && (
        <>
          {info && (
            <p className={p.success} role="status">
              <Mail size={14} aria-hidden="true" />
              {info}
            </p>
          )}
          <Field id="pw-code" label="6-digit code" value={code} onChange={(v) => { setCode(v.replace(/\D/g, '').slice(0, 6)); clear('code'); }} invalid={invalid.includes('code')}
                 inputRef={firstRef} inputMode="numeric" autoComplete="one-time-code" maxLength={24} placeholder="123456" className={p.code} />
          {errorBox}
          <div className={p.actions}>
            <button type="submit" className={p.primary} disabled={busy}>
              {busy ? 'Checking…' : 'Verify code'}
            </button>
            <button type="button" className={p.link} onClick={sendCode} disabled={busy || resendIn > 0}>
              {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
            </button>
            <button type="button" className={p.link} onClick={restart} disabled={busy}>
              <ArrowLeft size={12} aria-hidden="true" /> {signedIn ? 'Back' : 'Use a different email'}
            </button>
          </div>
        </>
      )}

      {step === 'password' && (
        <>
          <p className={p.lead}>
            <KeyRound size={13} aria-hidden="true" /> Code accepted — choose a new password.
          </p>
          <NewPassword password={password} setPassword={setPassword} confirm={confirm} setConfirm={setConfirm} invalid={invalid} clear={clear} firstRef={firstRef} />
          {errorBox}
          <div className={p.actions}>
            <button type="submit" className={p.primary} disabled={busy}>
              {busy ? 'Saving…' : 'Set new password'}
            </button>
          </div>
        </>
      )}
      <p className={p.note}>Codes expire in 10 minutes and work once. Your password must meet the same rules as sign-up.</p>
    </form>
  );
}
