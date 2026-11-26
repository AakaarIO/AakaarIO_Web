'use client';

// Pending invitations to Maintenance IO projects. Joining needs proof that you
// read the invited inbox (sign-up never checks it), so we email a 6-digit code
// to that address and confirm it here; then the project opens normally.

import { useState } from 'react';
import { MailCheck } from 'lucide-react';
import { useSingleFlight } from '@/lib/singleFlight';
import s from '../maintenance.module.css';
import { friendlyError } from '@/lib/friendlyError';

const AUTH = `${(process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000').replace(/\/$/, '')}/api/v1/app/user/auth`;

async function post(path, params) {
  let res;
  try {
    res = await fetch(`${AUTH}${path}?${new URLSearchParams(params)}`, { method: 'POST' });
  } catch {
    throw new Error('Can’t reach the API server.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.detail || data?.message || `The server answered ${res.status}.`);
  return data;
}

export default function InviteBanner({ invites, onJoined }) {
  const single = useSingleFlight();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  if (!invites?.length) return null;
  const email = invites[0].verify_email;
  const names = invites.map((i) => `${i.name} (${i.role})`).join(', ');

  const run = (fn) => single(async () => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  });

  return (
    <section className={s.welcome} aria-label="Pending invitations">
      <h2><MailCheck size={18} aria-hidden="true" /> You’re invited to {names}</h2>
      <p>Confirm <strong>{email}</strong> to join — we’ll email a 6-digit code to that address.</p>
      <div className={s.rowActions}>
        {!sent ? (
          <button type="button" className={s.btnPrimary} disabled={busy}
            onClick={() => run(async () => { await post('/send-otp', { email }); setSent(true); })}>
            Email me a code
          </button>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); run(async () => { await post('/verify-otp', { email, code }); await onJoined(); }); }}
            className={s.rowActions}>
            <label className={s.field}>
              <span>Code</span>
              <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric"
                autoComplete="one-time-code" aria-label="6-digit code" placeholder="123456" />
            </label>
            <button type="submit" className={s.btnPrimary} disabled={busy || code.length !== 6}>Join</button>
            <button type="button" className={s.btnGhost} disabled={busy}
              onClick={() => run(async () => { await post('/send-otp', { email }); })}>Send again</button>
          </form>
        )}
      </div>
      {error && <div role="alert" className={s.errorBox}><span>{error}</span></div>}
    </section>
  );
}
