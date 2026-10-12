'use client';

// Landing page for "Continue with Google". The API server redirects here as
// /auth/callback#token=…&uid=…&new=0|1 — a URL fragment, so the token is
// never sent to a server or written to access logs. Store it the same way
// email sign-in does, scrub it from the address bar, and continue to where
// the user was headed (lib/authReturn) or the default start page.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiUrl } from '@/lib/api';
import { setSession } from '@/lib/auth';
import { takeNext } from '@/lib/authReturn';

export default function AuthCallback() {
  const router = useRouter();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const token = params.get('token');
    // Remove the token from the address bar and browser history right away.
    window.history.replaceState(null, '', window.location.pathname);
    if (!token) {
      const t = setTimeout(() => setFailed(true), 0);
      return () => clearTimeout(t);
    }
    // Store it like email sign-in does: token plus profile (plan, admin),
    // which the plan badges and the CRM entry point read.
    let cancelled = false;
    fetch(apiUrl('/api/v1/app/user/auth/me'), { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((me) => {
        if (cancelled) return;
        setSession({ ...me, token });
        router.replace(takeNext('/prompt-entry'));
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#0d0e11', color: '#f5f5f7', fontFamily: 'system-ui, sans-serif' }}>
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
