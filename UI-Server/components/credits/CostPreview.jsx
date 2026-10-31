'use client';

/**
 * CostPreview — what an AI task will cost before it runs, and what it used after.
 *
 * Before: asks the credit engine for an estimate of `action` with this prompt
 * (debounced; reserves nothing) and shows the expected credits, the most that
 * will be held while it runs, and the balance.
 * After: pass `charged` (the X-Credits-Charged response header) to show the
 * actual amount; whatever was held beyond it has already been released.
 *
 * Numbers come from the server only.
 */

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Coins } from 'lucide-react';
import { creditsApi } from '@/lib/credits';
import { authToken } from '@/lib/sitehost';
import s from './CostPreview.module.css';

const num = (n) => Number(n || 0).toLocaleString('en-IN');

export default function CostPreview({ action, prompt, contextTokens = 0, charged = null, taskId = null }) {
  const [est, setEst] = useState(null);
  const [state, setState] = useState('idle');
  const ctrl = useRef(null);
  const signedIn = typeof window !== 'undefined' && !!authToken();

  useEffect(() => {
    if (!signedIn || !prompt || prompt.trim().length < 3) return undefined;
    const t = setTimeout(async () => {
      ctrl.current?.abort();
      const c = new AbortController();
      ctrl.current = c;
      setState('loading');
      try {
        setEst(await creditsApi.estimate(action, prompt, contextTokens, c.signal));
        setState('ready');
      } catch (e) {
        if (e?.name !== 'AbortError') setState('error');
      }
    }, 600);
    return () => clearTimeout(t);
  }, [action, prompt, contextTokens, signedIn]);

  if (!signedIn) {
    return (
      <p className={s.bar}>
        <Coins size={13} aria-hidden="true" /> <Link href="/login">Sign in</Link> to see what this costs in credits.
      </p>
    );
  }
  if (charged != null) {
    return (
      <p className={s.bar} data-tone="done" role="status">
        <Coins size={13} aria-hidden="true" />
        Used <b>{num(charged)}</b> credit{Number(charged) === 1 ? '' : 's'}
        {taskId && (
          <Link href="/settings#credits" className={s.link}>
            Receipt
          </Link>
        )}
      </p>
    );
  }
  if (state === 'idle' || !est) {
    return state === 'loading' ? <p className={s.bar}>Estimating…</p> : null;
  }
  const short = est.maxCredits > est.availableCredits;
  return (
    <p className={s.bar} data-tone={short ? 'warn' : undefined} aria-live="polite">
      <Coins size={13} aria-hidden="true" />
      About <b>{num(est.estimatedCredits)}</b> credit{est.estimatedCredits === 1 ? '' : 's'}
      <span className={s.sep}>·</span>
      up to {num(est.maxCredits)} held while it runs
      <span className={s.sep}>·</span>
      you have {num(est.availableCredits)}
      {short && (
        <Link href="/pricing" className={s.link}>
          Get more
        </Link>
      )}
    </p>
  );
}
