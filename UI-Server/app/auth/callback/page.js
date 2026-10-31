'use client';

// Landing page for "Continue with Google". The API server redirects here as
// /auth/callback#token=…&uid=…&new=0|1 — a URL fragment, so the token is
// never sent to a server or written to access logs. Store it the same way
// email sign-in does, scrub it from the address bar, and continue to where
// the user was headed (lib/authReturn) or the default start page.
//
// An account with 2FA on gets /auth/callback#twofa=<ticket> instead (security
// review F8): we ask for the authenticator code and swap ticket + code for a
// session at POST /auth/google/2fa. The ticket alone signs nobody in.

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from '@/lib/navigate';
import { takeNext } from '@/lib/authReturn';

const GOOGLE_2FA = '/api/v1/app/user/auth/google/2fa';

export default function AuthCallback() {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const [ticket, setTicket] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const done = useRef(false);

  const finish = (token) => {
    try {
      localStorage.setItem('authToken', token);
    } catch {
      /* storage blocked: the app can't keep the user signed in */
    }
    router.replace(takeNext('/prompt-entry'));
  };

  useEffect(() => {
    if (done.current) return undefined;
    done.current = true;
    const params = new URLSearchParams(window.location.hash.slice(1));
    const token = params.get('token');
    const twofa = params.get('twofa');
    // Remove the token / ticket from the address bar and browser history right away.
    window.history.replaceState(null, '', window.location.pathname);
    if (twofa) {
      const t = setTimeout(() => setTicket(twofa), 0);
      return () => clearTimeout(t);
    }
    if (!token) {
      const t = setTimeout(() => setFailed(true), 0);
      return () => clearTimeout(t);
    }
    finish(token);
    return undefined;
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    if (code.length !== 6 || loading) return;
    setError('');
    setLoading(true);
    try {
      const base = process.env.NEXT_PUBLIC_API_BASE_URL || '';
      const res = await fetch(`${base}${GOOGLE_2FA}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket, totp: code }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.token) return finish(body.token);
      if (body.code === 'TICKET_INVALID') {
        setTicket('');
        setFailed(true);
        return undefined;
      }
      if (res.status === 429) setError('Too many attempts — please wait a minute and try again.');
      else setError('That code isn’t right — try the current one.');
    } catch {
      setError('We couldn’t reach the server. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
    return undefined;
  };

  const shell = { minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#0d0e11', color: '#f5f5f7', fontFamily: 'system-ui, sans-serif', padding: 16 };

  if (ticket) {
    return (
      <main style={shell}>
        <form onSubmit={submit} style={{ width: '100%', maxWidth: 340, textAlign: 'center' }}>
          <p style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Two-factor authentication</p>
          <p style={{ fontSize: 14, opacity: 0.75, marginBottom: 16 }}>Enter the 6-digit code from your authenticator app.</p>
          <input
            aria-label="Authenticator code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="123456"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            autoFocus
            style={{ width: '100%', padding: '10px 12px', fontSize: 18, letterSpacing: 4, textAlign: 'center', borderRadius: 8, border: '1px solid #33353b', background: '#16171b', color: '#f5f5f7' }}
          />
          {error && (
            <p role="alert" style={{ color: '#ff6b6b', fontSize: 13, marginTop: 10 }}>
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={code.length !== 6 || loading}
            style={{ width: '100%', marginTop: 14, padding: '10px 12px', borderRadius: 8, border: 0, background: '#ff7a1a', color: '#0d0e11', fontWeight: 600, opacity: code.length !== 6 || loading ? 0.6 : 1, cursor: 'pointer' }}
          >
            {loading ? 'Checking…' : 'Verify and sign in'}
          </button>
          <Link href="/login" style={{ display: 'inline-block', marginTop: 14, color: '#ff7a1a', fontSize: 13 }}>
            Back to sign in
          </Link>
        </form>
      </main>
    );
  }

  return (
    <main style={shell}>
      {failed ? (
        <div style={{ textAlign: 'center' }}>
          <p style={{ fontSize: 16, marginBottom: 12 }}>Google sign-in didn’t complete.</p>
          <Link href="/login" style={{ color: '#ff7a1a', fontWeight: 600 }}>
            Back to sign in
          </Link>
        </div>
      ) : (
        <p style={{ fontSize: 15, opacity: 0.8 }}>Signing you in…</p>
      )}
    </main>
  );
}
