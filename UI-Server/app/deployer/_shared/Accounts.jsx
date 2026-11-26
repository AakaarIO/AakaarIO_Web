'use client';

// Connected provider accounts (Cloudflare for DNS automation, GitHub for
// private repositories) — the list hook and the "connect" form, shared by the
// Domains and Git tabs. Tokens go straight to the API, which checks them with
// the provider and stores them encrypted; they're never shown again.

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Github, Globe, Loader2, Lock } from 'lucide-react';
import { api } from '@/lib/sitehost';
import d from './domains.module.css';
import w from './workspace.module.css';
import { friendlyError } from '@/lib/friendlyError';

function Err({ text }) {
  if (!text) return null;
  return (
    <p className={d.lastError} role="alert">
      <AlertTriangle size={12} aria-hidden="true" /> {text}
    </p>
  );
}

export function useAccounts() {
  const [accounts, setAccounts] = useState([]);
  const load = useCallback(async () => {
    try {
      setAccounts((await api.providers()).accounts);
    } catch {
      /* shown by the panels that need it */
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);
  return { accounts, reload: load };
}

export function ConnectAccount({ provider, onAdded }) {
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const help =
    provider === 'cloudflare'
      ? { title: 'Connect Cloudflare', text: 'Create an API token at dash.cloudflare.com → My Profile → API Tokens with “Zone · DNS · Edit” for your domain’s zone.', url: 'https://dash.cloudflare.com/profile/api-tokens' }
      : { title: 'Connect GitHub', text: 'For private repositories: a fine-grained token with read access to “Contents” of the repository.', url: 'https://github.com/settings/personal-access-tokens/new' };
  if (!open) {
    return (
      <button type="button" className={d.ghost} onClick={() => setOpen(true)}>
        {provider === 'github' ? <Github size={14} /> : <Globe size={14} />} {help.title}
      </button>
    );
  }
  return (
    <form
      className={w.connect}
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr('');
        try {
          const acc = await api.addProvider({ provider, token: token.trim() });
          setToken('');
          setOpen(false);
          onAdded?.(acc);
        } catch (error) {
          setErr(friendlyError(error));
        } finally {
          setBusy(false);
        }
      }}
    >
      <b>{help.title}</b>
      <small>
        {help.text}{' '}
        <a href={help.url} target="_blank" rel="noopener noreferrer">
          Create a token
        </a>
      </small>
      <div className={d.searchRow}>
        <Lock size={14} aria-hidden="true" />
        <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Paste the token" aria-label={`${provider} API token`} autoComplete="off" spellCheck={false} />
        <button type="submit" className={d.primary} disabled={busy || token.trim().length < 10}>
          {busy ? <Loader2 size={14} className={d.spin} /> : 'Connect'}
        </button>
      </div>
      <small className={w.dim}>Checked with {provider === 'github' ? 'GitHub' : 'Cloudflare'} before it’s saved, stored encrypted, and never shown again.</small>
      <Err text={err} />
      <button type="button" className={w.linkBtn} onClick={() => setOpen(false)}>
        Cancel
      </button>
    </form>
  );
}

