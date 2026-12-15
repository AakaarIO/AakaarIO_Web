'use client';

/**
 * /workspace/verify — two-step verification (2FA) with an authenticator app.
 *
 *   from ORION's vault   enter a code → back to the vault with a one-minute proof
 *   from Settings        /workspace/verify?setup=1 → turn it on, and stay here
 *
 * Someone who hasn't turned it on yet does that first: scan the QR code, type
 * the code it shows. The server never shows the QR again once it's on.
 *   GET/POST /api/v1/app/user/auth/2fa/{uid}   set up
 *   GET/POST /api/v1/app/orion/verify          is it on · check a code for ORION
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowLeft, Check, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { setNext } from '@/lib/authReturn';
import { twoStep } from '@/lib/twoStep';
import s from '../crm/crm.module.css';

const PATH = '/workspace/verify';

export default function VerifyPage() {
  // loading · signedout · problem · setup · code · on
  const [phase, setPhase] = useState('loading');
  const [me, setMe] = useState(null);
  const [qr, setQr] = useState('');
  const [setupKey, setSetupKey] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fromSettings = useRef(false);

  const load = useCallback(async () => {
    setError('');
    setPhase('loading');
    let token = null;
    try {
      token = localStorage.getItem('authToken');
    } catch {
      /* storage blocked */
    }
    if (!token) {
      setPhase('signedout');
      return;
    }
    try {
      const who = await twoStep.status();
      setMe(who);
      if (who.twofa) {
        setPhase(fromSettings.current ? 'on' : 'code');
      } else {
        const setup = await twoStep.setup(who.uid);
        setQr(setup.qr);
        setSetupKey(setup.key);
        setPhase('setup');
      }
    } catch (e) {
      if (e.status === 401) setPhase('signedout');
      else {
        setError(e.message);
        setPhase('problem');
      }
    }
  }, []);

  useEffect(() => {
    fromSettings.current = new URLSearchParams(window.location.search).get('setup') === '1';
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const submit = async (e) => {
    e.preventDefault();
    if (code.length < 6 || busy) return;
    setBusy(true);
    setError('');
    try {
      if (phase === 'setup') await twoStep.confirm(me.uid, code);
      if (fromSettings.current) {
        setPhase('on');
        setBusy(false);
        return;
      }
      const { redirect } = await twoStep.verify(code);
      window.location.assign(redirect);
    } catch (err) {
      setBusy(false);
      setCode('');
      // The set-up code was right but the next step failed: it's on now, so just ask for a code.
      if (phase === 'setup' && err.step === 'verify') setPhase('code');
      setError(err.message);
    }
  };

  const form = (label) => (
    <form className={s.form} onSubmit={submit} noValidate>
      <div className={s.group}>
        <label htmlFor="twostep-code">6-digit code</label>
        <div className={s.field} data-invalid={error ? 'true' : undefined}>
          <KeyRound size={15} aria-hidden="true" />
          <input id="twostep-code" autoFocus inputMode="numeric" autoComplete="one-time-code" placeholder="123456" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} aria-invalid={error ? true : undefined} />
        </div>
      </div>
      {error && (
        <p className={s.error} role="alert">
          <AlertCircle size={14} aria-hidden="true" />
          {error}
        </p>
      )}
      <button type="submit" className={s.primary} disabled={busy || code.length < 6}>
        {busy && <Loader2 size={16} className={s.spin} aria-hidden="true" />}
        {label}
      </button>
    </form>
  );

  return (
    <div className={s.page} data-phase="signin">
      <div className={s.sky} aria-hidden="true" />
      <header className={s.top}>
        <Link href={fromSettings.current ? '/settings' : '/workspace/crm'} className={s.back}>
          <ArrowLeft size={15} aria-hidden="true" /> Back
        </Link>
      </header>
      <main style={{ display: 'grid', placeItems: 'center', minHeight: '100%', padding: '72px 16px 24px', overflowY: 'auto' }}>
        <div className={s.card} aria-live="polite">
          {phase === 'loading' && <p className={s.subtitle}>Checking your account…</p>}

          {phase === 'signedout' && (
            <>
              <h1 className={s.title}>Sign in first</h1>
              <p className={s.subtitle}>Then you can confirm it’s you.</p>
              <Link href="/login" className={s.primary} onClick={() => setNext(PATH + window.location.search)}>
                Sign in
              </Link>
            </>
          )}

          {phase === 'problem' && (
            <>
              <h1 className={s.title}>That didn’t work</h1>
              <p className={s.subtitle} role="alert">{error}</p>
              <button type="button" className={s.primary} onClick={load}>Try again</button>
            </>
          )}

          {phase === 'setup' && (
            <>
              <h1 className={s.title}>Set up two-step verification</h1>
              <p className={s.subtitle}>
                Scan this with an authenticator app, such as Google Authenticator or Microsoft Authenticator, then type the code it shows for {me?.email}.
              </p>
              {qr && <img src={qr} alt="QR code for your authenticator app" width={184} height={184} style={{ display: 'block', margin: '4px auto 14px', borderRadius: 10, background: '#fff', padding: 8 }} />}
              {setupKey && (
                <p className={s.fine} style={{ justifyContent: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
                  Can’t scan it? Enter this key in the app instead:
                  <code style={{ fontFamily: 'ui-monospace, monospace', letterSpacing: '0.06em', userSelect: 'all', color: 'inherit' }}>{setupKey}</code>
                </p>
              )}
              {form('Turn it on')}
              <p className={s.fine}>
                <ShieldCheck size={13} aria-hidden="true" />
                You’ll need a code from this phone each time you sign in to AakaarIO, so keep it safe.
              </p>
            </>
          )}

          {phase === 'code' && (
            <>
              <h1 className={s.title}>Confirm it’s you</h1>
              <p className={s.subtitle}>Open your authenticator app and type the code for {me?.email}. ORION’s vault opens next.</p>
              {form('Confirm')}
            </>
          )}

          {phase === 'on' && (
            <>
              <h1 className={s.title}>
                <Check size={20} aria-hidden="true" style={{ verticalAlign: '-3px' }} /> Two-step verification is on
              </h1>
              <p className={s.subtitle}>You’ll enter a code from your authenticator app when you sign in, and when you open ORION’s vault.</p>
              <Link href="/settings#password" className={s.primary}>Back to Settings</Link>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
