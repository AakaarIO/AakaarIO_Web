'use client';

// A token the server no longer accepts (signed out everywhere, password
// changed, a rebuilt database, another server's key) used to leave the app
// looking signed in while every call failed with 401. This drops such a token
// and sends the person to sign in again, back to where they were.
//
// A 401 alone isn't proof: a wrong 2FA code also answers 401 with a good
// token. So the token is confirmed dead with one authenticated read first —
// on load, and after any 401 to a request that carried it.

import { useEffect } from 'react';
import { API_BASE } from '@/lib/api';

const CHECK = '/api/v1/app/credits/wallet';
const OPEN_PAGES = ['/login', '/signup', '/forgot-password', '/auth'];

function token() {
  try {
    return localStorage.getItem('authToken');
  } catch {
    return null;
  }
}

export default function SessionGuard() {
  useEffect(() => {
    const realFetch = window.fetch.bind(window);
    let checking = null;

    const signOut = () => {
      try {
        localStorage.removeItem('authToken');
      } catch {}
      const here = window.location.pathname + window.location.search;
      if (OPEN_PAGES.some((p) => window.location.pathname.startsWith(p))) return;
      window.location.assign(`/login?next=${encodeURIComponent(here)}`);
    };

    // Is `t` still accepted? Only a definite 401 counts as "no".
    const confirm = (t) => {
      if (!checking) {
        checking = realFetch(`${API_BASE.replace(/\/$/, '')}${CHECK}`, { headers: { Authorization: `Bearer ${t}` } })
          .then((r) => {
            if (r.status === 401 && token() === t) signOut();
          })
          .catch(() => {}) // offline or the API restarting: keep the token
          .finally(() => {
            checking = null;
          });
      }
      return checking;
    };

    const sent = (input, init) => {
      const h = init?.headers ?? (input instanceof Request ? input.headers : null);
      if (!h) return null;
      const v = h instanceof Headers ? h.get('Authorization') : h.Authorization || h.authorization;
      return v?.startsWith('Bearer ') ? v.slice(7) : null;
    };

    window.fetch = async (input, init) => {
      const res = await realFetch(input, init);
      if (res.status === 401) {
        const t = sent(input, init);
        if (t && t === token()) confirm(t);
      }
      return res;
    };

    const t = token();
    if (t) confirm(t);

    return () => {
      window.fetch = realFetch;
    };
  }, []);

  return null;
}
